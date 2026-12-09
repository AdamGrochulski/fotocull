import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { frameSize, originalFrames, previewFrames, thumbFrames, type Frame } from "../lib/frames";
import {
  histogramFor,
  overlayFor,
  peekHistogram,
  peekOverlay,
  CLIP_HIGH,
  CLIP_LOW,
  type Histogram,
  type OverlayKind,
  type Pixels,
} from "../lib/analysis";
import { useT } from "../i18n";
import type { FaceBox } from "../lib/faces";
import { adjustKeyString, cropScale, type Adjust } from "../lib/adjust";
import { tonedFrame } from "../lib/adjustFrames";
import { Icon } from "./Icon";
import "./PhotoViewer.css";

interface PhotoViewerProps {
  /** Cached ~2560 px preview: what the viewer normally draws. */
  previewSrc?: string;
  /** Cached thumbnail, drawn as an instant placeholder until the preview is in. */
  thumbSrc?: string;
  /** Original JPG, decoded only when zooming past the preview's detail. */
  originalSrc?: string;
  /** Upright size of the original: the viewer's coordinate space. */
  width?: number;
  height?: number;
  /** EXIF orientation of the original (for webviews that ignore it). */
  orientation?: number | null;
  /** Base name (for labels). */
  label: string;
  /** Keep zoom and position when the photo changes (to compare a burst). */
  lockView?: boolean;
  /** Shows a lock toggle in the toolbar when given. */
  onToggleLock?: () => void;
  /** Viewers sharing a group follow each other's zoom and pan (compare). */
  syncGroup?: string;
  /** Peaking and clipping stay on from photo to photo (the single view). */
  keepTools?: boolean;
  /** Show the histogram panel. */
  showHistogram?: boolean;
  /** Shows a histogram toggle in the toolbar when given. */
  onToggleHistogram?: () => void;
  /** Face boxes to outline (shares of the upright picture). */
  faceBoxes?: FaceBox[];
  /** A JPG correction to show, live (none: the photo as it is). */
  adjust?: Adjust;
  /** Panels over the photo (the correction). */
  children?: React.ReactNode;
  /** The preview file didn't load (removed from the cache, say). */
  onPreviewFailed?: () => void;
}

/** Imperative controls, driven by the review screen's keyboard shortcuts. */
export interface PhotoViewerHandle {
  fit: () => void;
  actual: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  togglePeaking: () => void;
  toggleClipping: () => void;
}

const MAX_SCALE = 8;
const ZOOM_STEP = 1.2;
/** Cap the analysis resolution (longest side) for speed. */
const SAMPLE_MAX_SIDE = 1600;
/** Load the original once the screen shows more detail than the preview has. */
const ORIGINAL_NEEDED_AT = 1.05;
/** Dwelling on a photo this long pre-decodes its original for a quick zoom. */
const ORIGINAL_DWELL_MS = 900;
/** Only show the spinner if the photo takes longer than this to appear. */
const SPINNER_DELAY_MS = 180;

/** How far the image may be panned past a frame edge, as a fraction of viewport. */
const OVERSCROLL = 0.12;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** A view independent of image size: scale + normalised centre point. */
interface SharedView {
  scale: number;
  cx: number;
  cy: number;
}

/** View shared across photos while the zoom is locked. */
const locked: SharedView = { scale: 0, cx: 0.5, cy: 0.5 };

/** Overlays left on in the single view, for this run only: the app always
 * starts photo first. */
const keptTools = { peaking: false, clipping: false };
/** Face boxes: the accent, so they don't read as peaking (green) or clipping. */
const FACE_STROKE = "#9d8cff";

/** Synced viewers (compare): each group's members get every user move. */
const syncGroups = new Map<string, Set<(v: SharedView, from: symbol) => void>>();

/**
 * Canvas 2D photo inspector: fit / 100% / cursor-anchored wheel zoom / drag pan.
 *
 * It stays mounted while the photo changes: the next photo's decoded preview
 * usually sits in the frame cache already, so switching is a redraw. Until it
 * arrives the thumbnail is drawn scaled up, so the right photo is on screen at
 * once, never the previous one. The original is decoded only for deep zoom.
 *
 * "inspect = photo first": the image sits on a neutral near-black ground with no
 * colour cast, so exposure and white balance can be judged honestly. Focus peaking
 * paints green only where edges are sharp, and is an opt-in overlay (default OFF).
 */
export const PhotoViewer = forwardRef<PhotoViewerHandle, PhotoViewerProps>(
  function PhotoViewer(
    {
      previewSrc,
      thumbSrc,
      originalSrc,
      width,
      height,
      orientation,
      label,
      lockView,
      onToggleLock,
      syncGroup,
      keepTools,
      showHistogram,
      onToggleHistogram,
      faceBoxes,
      adjust,
      children,
      onPreviewFailed,
    },
    ref,
  ) {
  const t = useT();
  const tx = t.review.viewer;
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // What is drawn: the best frame available for the current photo.
  const frames = useRef<{ thumb?: Frame; preview?: Frame; original?: Frame }>({});
  // Coordinate space = upright original size, so frames of any resolution
  // swap in without moving the view.
  const dims = useRef({ w: 0, h: 0 });

  // View transform, in CSS pixels: screen = offset + imagePx * scale.
  const view = useRef({ scale: 1, offsetX: 0, offsetY: 0, fit: 1 });
  const drag = useRef<{ x: number; y: number } | null>(null);

  const [ready, setReady] = useState(false);
  const [showSpinner, setShowSpinner] = useState(false);
  const [error, setError] = useState(false);
  const [peaking, setPeaking] = useState(() => !!keepTools && keptTools.peaking);
  const [clipping, setClipping] = useState(() => !!keepTools && keptTools.clipping);
  const [histogram, setHistogram] = useState<Histogram | null>(null);
  const [zoomPct, setZoomPct] = useState(100);
  // Overlays are read inside draw() via refs so draw() stays identity-stable.
  const peakingRef = useRef(peaking);
  const clippingRef = useRef(clipping);
  const showHistogramRef = useRef(!!showHistogram);
  showHistogramRef.current = !!showHistogram;
  const facesRef = useRef(faceBoxes);
  facesRef.current = faceBoxes;
  const adjustRef = useRef(adjust);
  adjustRef.current = adjust;
  const adjustKey = adjust ? adjustKeyString(adjust) : "";
  const previewSrcRef = useRef(previewSrc);
  previewSrcRef.current = previewSrc;
  const orientationRef = useRef(orientation);
  orientationRef.current = orientation;
  const lockRef = useRef(!!lockView);
  lockRef.current = !!lockView;
  // Only the viewer with a lock toggle (single view) remembers the shared
  // locked view; compare cells must not overwrite it.
  const lockableRef = useRef(!!onToggleLock);
  lockableRef.current = !!onToggleLock;
  const readyRef = useRef(false);
  const originalSrcRef = useRef(originalSrc);
  originalSrcRef.current = originalSrc;

  // --- drawing -------------------------------------------------------------
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const { w, h } = dims.current;
    const f = frames.current;
    const { scale, offsetX, offsetY } = view.current;
    // The original only once it's needed for detail; the thumb as a stand-in.
    const deep = scale * dpr > previewDensity() * ORIGINAL_NEEDED_AT;
    const original = usable(f.original);
    const preview = usable(f.preview);
    const frame = (deep && original) || preview || original || usable(f.thumb);
    if (!frame || !w || !h) return;

    ctx.setTransform(scale * dpr, 0, 0, scale * dpr, offsetX * dpr, offsetY * dpr);
    // Pixel-exact when magnifying the original, smooth otherwise.
    ctx.imageSmoothingEnabled = frame !== original || scale < 1;
    ctx.imageSmoothingQuality = "high";
    // A correction: its tone on the frame's pixels, its straightening here
    // (turned about the centre and cut to the frame, as the export does).
    const adj = adjustRef.current;
    const angle = adj?.angle ?? 0;
    if (angle) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.clip();
      const keep = cropScale(w, h, angle);
      ctx.translate(w / 2, h / 2);
      ctx.scale(1 / keep, 1 / keep);
      ctx.rotate((angle * Math.PI) / 180);
      ctx.translate(-w / 2, -h / 2);
    }
    drawUpright(ctx, tonedFrame(frame, adj), w, h, orientation);

    // Overlays are made from the preview at a capped resolution and stretched
    // over the image; until they exist the photo shows without them.
    const key = previewSrcRef.current;
    let missing = false;
    for (const [kind, on] of [
      ["clipping", clippingRef.current],
      ["peaking", peakingRef.current],
    ] as [OverlayKind, boolean][]) {
      if (!on || !key) continue;
      const overlay = peekOverlay(key, kind);
      if (!overlay) {
        missing = true;
        continue;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(overlay, 0, 0, w, h);
    }
    if (missing || (showHistogramRef.current && key && !peekHistogram(key))) analyzeSoon();

    const faces = facesRef.current;
    if (faces?.length) {
      ctx.lineWidth = 2 / scale;
      ctx.strokeStyle = FACE_STROKE;
      for (const [x, y, bw, bh] of faces) ctx.strokeRect(x * w, y * h, bw * w, bh * h);
    }
    if (angle) ctx.restore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orientation]);

  useEffect(() => {
    draw();
  }, [faceBoxes, adjustKey, draw]);

  /** The preview's pixels, upright, at most SAMPLE_MAX_SIDE on the long side. */
  function samplePreview(): Pixels | null {
    const src = usable(frames.current.preview);
    const { w: iw, h: ih } = dims.current;
    if (!src || !iw || !ih) return null;
    const s = Math.min(1, SAMPLE_MAX_SIDE / Math.max(iw, ih));
    const w = Math.max(1, Math.round(iw * s));
    const h = Math.max(1, Math.round(ih * s));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.scale(w / iw, h / ih);
    drawUpright(ctx, src, iw, ih, orientationRef.current);
    return { data: ctx.getImageData(0, 0, w, h).data, w, h };
  }

  // Analysis runs after the photo is drawn, so moving on never waits for it.
  const analyzing = useRef<string | null>(null);
  function analyzeSoon() {
    const key = previewSrcRef.current;
    if (!key || analyzing.current === key || !usable(frames.current.preview)) return;
    analyzing.current = key;
    window.setTimeout(() => {
      analyzing.current = null;
      if (previewSrcRef.current !== key) return;
      let made = false;
      for (const [kind, on] of [
        ["clipping", clippingRef.current],
        ["peaking", peakingRef.current],
      ] as [OverlayKind, boolean][]) {
        if (on && !peekOverlay(key, kind)) made = !!overlayFor(key, kind, samplePreview) || made;
      }
      if (showHistogramRef.current) setHistogram(histogramFor(key, samplePreview));
      if (made) draw();
    }, 0);
  }

  /** Preview pixels per original pixel (1 when there's no preview yet). */
  function previewDensity() {
    const p = frames.current.preview;
    if (!p || !dims.current.w) return 1;
    const { w, h } = frameSize(p);
    return Math.max(w, h) / Math.max(dims.current.w, dims.current.h);
  }

  const syncId = useRef(Symbol("viewer"));
  const syncGroupRef = useRef(syncGroup);
  syncGroupRef.current = syncGroup;

  // `publish`: the user moved this view, so synced viewers should follow.
  const applyView = useCallback(
    (next: Partial<typeof view.current>, publish = false) => {
      const merged = { ...view.current, ...next };
      // Pan clamp, per axis: if the scaled image fits within the canvas on that
      // axis it locks centred; if it's larger you can pan its edges to the frame
      // border, plus a small overscroll for comfort, never enough to lose it.
      const canvas = canvasRef.current;
      const { w, h } = dims.current;
      if (canvas && w && h) {
        const cw = canvas.clientWidth;
        const ch = canvas.clientHeight;
        const iw = w * merged.scale;
        const ih = h * merged.scale;
        if (iw <= cw) {
          merged.offsetX = (cw - iw) / 2;
        } else {
          const slack = cw * OVERSCROLL;
          merged.offsetX = clamp(merged.offsetX, cw - iw - slack, slack);
        }
        if (ih <= ch) {
          merged.offsetY = (ch - ih) / 2;
        } else {
          const slack = ch * OVERSCROLL;
          merged.offsetY = clamp(merged.offsetY, ch - ih - slack, slack);
        }
        const shared: SharedView = {
          scale: merged.scale,
          cx: (cw / 2 - merged.offsetX) / iw,
          cy: (ch / 2 - merged.offsetY) / ih,
        };
        // Remember where we are, so a locked view carries to the next photo.
        if (lockableRef.current) Object.assign(locked, shared);
        const group = syncGroupRef.current && syncGroups.get(syncGroupRef.current);
        if (publish && group) {
          group.forEach((follow) => follow({ ...shared }, syncId.current));
        }
      }
      view.current = merged;
      setZoomPct(Math.round(view.current.scale * 100));
      if (
        view.current.scale * (window.devicePixelRatio || 1) >
        previewDensity() * ORIGINAL_NEEDED_AT
      ) {
        loadOriginal();
      }
      draw();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draw],
  );

  const fitScale = useCallback(() => {
    const canvas = canvasRef.current;
    const { w, h } = dims.current;
    if (!canvas || !w || !h) return 1;
    return Math.min(canvas.clientWidth / w, canvas.clientHeight / h);
  }, []);

  const fitToView = useCallback(
    (publish = false) => {
      const canvas = canvasRef.current;
      const { w, h } = dims.current;
      if (!canvas || !w || !h) return;
      const fit = fitScale();
      applyView(
        {
          scale: fit,
          fit,
          offsetX: (canvas.clientWidth - w * fit) / 2,
          offsetY: (canvas.clientHeight - h * fit) / 2,
        },
        publish,
      );
    },
    [applyView, fitScale],
  );

  /** Show `v` (from the lock or a synced viewer) in this viewer's own size. */
  const applyShared = useCallback(
    (v: SharedView) => {
      const canvas = canvasRef.current;
      const { w, h } = dims.current;
      if (!canvas || !w || !h || !v.scale) return;
      applyView({
        fit: fitScale(),
        scale: v.scale,
        offsetX: canvas.clientWidth / 2 - v.cx * w * v.scale,
        offsetY: canvas.clientHeight / 2 - v.cy * h * v.scale,
      });
    },
    [applyView, fitScale],
  );

  // Join the sync group: follow moves made in the other viewers.
  useEffect(() => {
    if (!syncGroup) return;
    const follow = (v: SharedView, from: symbol) => {
      if (from !== syncId.current) applyShared(v);
    };
    let group = syncGroups.get(syncGroup);
    if (!group) syncGroups.set(syncGroup, (group = new Set()));
    group.add(follow);
    return () => {
      group!.delete(follow);
    };
  }, [syncGroup, applyShared]);

  /** Restore the shared locked view (same scale, same relative centre). */
  const applyLocked = useCallback(() => {
    if (!locked.scale) fitToView();
    else applyShared({ ...locked });
  }, [applyShared, fitToView]);

  const zoomAround = useCallback(
    (mx: number, my: number, factor: number) => {
      const { scale, offsetX, offsetY, fit } = view.current;
      const min = Math.min(fit, 1);
      const target = Math.max(min, Math.min(MAX_SCALE, scale * factor));
      if (target === scale) return;
      const ix = (mx - offsetX) / scale;
      const iy = (my - offsetY) / scale;
      applyView(
        {
          scale: target,
          offsetX: mx - ix * target,
          offsetY: my - iy * target,
        },
        true,
      );
    },
    [applyView],
  );

  const zoomCentered = useCallback(
    (factorOrScale: number, absolute = false) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const cx = canvas.clientWidth / 2;
      const cy = canvas.clientHeight / 2;
      if (absolute) {
        const { scale } = view.current;
        zoomAround(cx, cy, factorOrScale / scale);
      } else {
        zoomAround(cx, cy, factorOrScale);
      }
    },
    [zoomAround],
  );

  // --- original (deep zoom) ------------------------------------------------
  const loadingOriginal = useRef<string | null>(null);
  function loadOriginal() {
    const src = originalSrcRef.current;
    if (!src || frames.current.original || loadingOriginal.current === src) return;
    loadingOriginal.current = src;
    originalFrames
      .load(src)
      .then((frame) => {
        if (originalSrcRef.current !== src) return;
        frames.current.original = frame;
        draw();
      })
      .catch(() => {
        /* stay on the preview */
      });
  }

  // --- photo change ----------------------------------------------------------
  // Runs when the photo (its preview) changes. Whatever is already decoded is
  // drawn in this same frame; the rest streams in.
  useEffect(() => {
    let cancelled = false;
    setError(false);
    if (!keepTools) {
      setPeaking(false);
      peakingRef.current = false;
      setClipping(false);
      clippingRef.current = false;
    }
    setHistogram(previewSrc ? (peekHistogram(previewSrc) ?? null) : null);
    loadingOriginal.current = null;

    const w = width ?? 0;
    const h = height ?? 0;
    const sameSize = dims.current.w === w && dims.current.h === h;
    dims.current = { w, h };
    frames.current = {
      thumb: thumbSrc ? thumbFrames.peek(thumbSrc) : undefined,
      preview: previewSrc ? previewFrames.peek(previewSrc) : undefined,
      original: originalSrc ? originalFrames.peek(originalSrc) : undefined,
    };

    const placeView = () => {
      if (lockRef.current && sameSize) applyLocked();
      else fitToView();
    };
    const hasSomething = () => !!(frames.current.preview || frames.current.thumb);
    if (w && h) placeView();
    setReady(hasSomething());
    setShowSpinner(false);
    const spinnerTimer = window.setTimeout(() => {
      if (!cancelled && !hasSomething()) setShowSpinner(true);
    }, SPINNER_DELAY_MS);

    if (thumbSrc && !frames.current.thumb) {
      thumbFrames
        .load(thumbSrc)
        .then((f) => {
          if (cancelled) return;
          frames.current.thumb = f;
          setReady(true);
          setShowSpinner(false);
          draw();
        })
        .catch(() => {});
    }
    if (previewSrc && !frames.current.preview) {
      previewFrames
        .load(previewSrc)
        .then((f) => {
          if (cancelled) return;
          frames.current.preview = f;
          setReady(true);
          setShowSpinner(false);
          draw();
        })
        .catch(() => {
          if (cancelled) return;
          setError(true);
          onPreviewFailed?.();
        });
    }

    // Dwelling on a photo: pre-decode its original so zooming in is instant.
    const dwell = window.setTimeout(() => !cancelled && loadOriginal(), ORIGINAL_DWELL_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(spinnerTimer);
      window.clearTimeout(dwell);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewSrc, thumbSrc, originalSrc, width, height]);

  // Pin this photo's frames so other viewers' loads can't close them while
  // they're on screen (compare shows more originals than the cache keeps).
  useEffect(() => {
    if (thumbSrc) thumbFrames.acquire(thumbSrc);
    if (previewSrc) previewFrames.acquire(previewSrc);
    if (originalSrc) originalFrames.acquire(originalSrc);
    return () => {
      if (thumbSrc) thumbFrames.release(thumbSrc);
      if (previewSrc) previewFrames.release(previewSrc);
      if (originalSrc) originalFrames.release(originalSrc);
    };
  }, [thumbSrc, previewSrc, originalSrc]);

  // React to container resize (window resize, fullscreen toggle). If the view is
  // still at Fit, re-fit to the new size; if the user has zoomed in, keep their
  // scale but re-clamp the pan so nothing drifts out of bounds.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (!dims.current.w) return;
      const { scale, fit } = view.current;
      if (Math.abs(scale - fit) < 1e-3) fitToView();
      else applyView({ fit: fitScale() });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitToView, applyView, fitScale]);

  // --- overlays ---------------------------------------------------------------
  const togglePeaking = useCallback(() => {
    const next = !peakingRef.current;
    peakingRef.current = next;
    if (keepTools) keptTools.peaking = next;
    setPeaking(next);
    draw();
  }, [draw, keepTools]);

  const toggleClipping = useCallback(() => {
    const next = !clippingRef.current;
    clippingRef.current = next;
    if (keepTools) keptTools.clipping = next;
    setClipping(next);
    draw();
  }, [draw, keepTools]);

  // The histogram panel was opened: fill it.
  useEffect(() => {
    if (showHistogram) draw();
  }, [showHistogram, draw]);

  // Expose zoom/fit/peaking so the review screen's keyboard shortcuts can drive
  // the viewer without the toolbar.
  useImperativeHandle(
    ref,
    () => ({
      fit: () => fitToView(true),
      actual: () => zoomCentered(1, true),
      zoomIn: () => zoomCentered(ZOOM_STEP),
      zoomOut: () => zoomCentered(1 / ZOOM_STEP),
      togglePeaking,
      toggleClipping,
    }),
    [fitToView, zoomCentered, togglePeaking, toggleClipping],
  );

  // --- pointer interaction -------------------------------------------------
  readyRef.current = ready;
  // React registers wheel listeners as passive, where preventDefault is
  // ignored (and Ctrl+wheel would zoom the whole page), so attach it natively.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    function onWheel(e: WheelEvent) {
      e.preventDefault();
      if (!readyRef.current) return;
      const rect = canvas!.getBoundingClientRect();
      zoomAround(e.clientX - rect.left, e.clientY - rect.top, e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
    }
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [zoomAround]);

  function onPointerDown(e: React.PointerEvent) {
    if (!ready) return;
    drag.current = { x: e.clientX, y: e.clientY };
    canvasRef.current?.setAttribute("data-dragging", "");
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x;
    const dy = e.clientY - drag.current.y;
    drag.current = { x: e.clientX, y: e.clientY };
    applyView(
      {
        offsetX: view.current.offsetX + dx,
        offsetY: view.current.offsetY + dy,
      },
      true,
    );
  }
  function onPointerUp(e: React.PointerEvent) {
    drag.current = null;
    canvasRef.current?.removeAttribute("data-dragging");
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* pointer already released */
    }
  }
  function onDoubleClick(e: React.MouseEvent) {
    if (!ready) return;
    const rect = canvasRef.current!.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    // Toggle between fit and 100%.
    if (view.current.scale > view.current.fit * 1.05) fitToView(true);
    else zoomAround(mx, my, 1 / view.current.scale);
  }

  return (
    <div className="pv" ref={containerRef}>
      {children}
      {error ? (
        <div className="pv-msg">{tx.loadFailed}</div>
      ) : !ready && showSpinner ? (
        <div className="pv-msg">
          <div className="scan-spinner" aria-hidden />
        </div>
      ) : null}

      <canvas
        ref={canvasRef}
        className="pv-canvas"
        style={{ visibility: ready && !error ? "visible" : "hidden" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
        onDoubleClick={onDoubleClick}
        aria-label={tx.inspect(label)}
      />

      {showHistogram && ready && !error && <HistogramPanel histogram={histogram} />}

      {ready && !error && (
        <div className="pv-toolbar" role="toolbar">
          <button className="pv-tool" onClick={() => zoomCentered(1 / ZOOM_STEP)} title={tx.zoomOut}>
            −
          </button>
          <span className="pv-zoom">{zoomPct}%</span>
          <button className="pv-tool" onClick={() => zoomCentered(ZOOM_STEP)} title={tx.zoomIn}>
            +
          </button>
          <span className="pv-sep" />
          <button className="pv-tool" onClick={() => fitToView(true)} title={tx.fitTitle}>
            {tx.fit}
          </button>
          <button className="pv-tool" onClick={() => zoomCentered(1, true)} title={tx.actualTitle}>
            100%
          </button>
          <span className="pv-sep" />
          <button
            className={`pv-tool pv-peak ${peaking ? "is-on" : ""}`}
            onClick={togglePeaking}
            title={tx.peakingTitle}
            aria-pressed={peaking}
          >
            <Icon name="focus" /> {tx.peaking}
          </button>
          <button
            className={`pv-tool pv-clip ${clipping ? "is-on" : ""}`}
            onClick={toggleClipping}
            title={tx.clippingTitle}
            aria-pressed={clipping}
          >
            {tx.clipping}
          </button>
          {onToggleHistogram && (
            <button
              className={`pv-tool pv-histbtn ${showHistogram ? "is-on" : ""}`}
              onClick={onToggleHistogram}
              title={tx.histogramTitle}
              aria-pressed={!!showHistogram}
            >
              {tx.histogram}
            </button>
          )}
          {onToggleLock && (
            <button
              className={`pv-tool pv-lock ${lockView ? "is-on" : ""}`}
              onClick={onToggleLock}
              title={tx.lockTitle}
              aria-pressed={!!lockView}
            >
              {tx.lock}
            </button>
          )}
        </div>
      )}
    </div>
  );
});

/** The frame, unless it's missing or a bitmap that has been closed. */
function usable(f: Frame | undefined): Frame | undefined {
  return f && frameSize(f).w > 0 ? f : undefined;
}

/**
 * Draw `frame` upright into the `w` x `h` box. Previews are stored upright; an
 * original is too in webviews that honour EXIF orientation. If a frame's
 * aspect doesn't match the box (EXIF ignored), rotate it here.
 */
function drawUpright(
  ctx: CanvasRenderingContext2D,
  frame: Frame | HTMLCanvasElement,
  w: number,
  h: number,
  orientation?: number | null,
) {
  const { w: fw, h: fh } = frameSize(frame);
  const boxPortrait = h > w;
  const framePortrait = fh > fw;
  if (boxPortrait === framePortrait || (orientation !== 6 && orientation !== 8)) {
    ctx.drawImage(frame, 0, 0, w, h);
    return;
  }
  ctx.save();
  if (orientation === 6) {
    // Stored rotated 90° counter-clockwise: turn it clockwise.
    ctx.translate(w, 0);
    ctx.rotate(Math.PI / 2);
  } else {
    ctx.translate(0, h);
    ctx.rotate(-Math.PI / 2);
  }
  ctx.drawImage(frame, 0, 0, h, w);
  ctx.restore();
}

const HIST_W = 192;
const HIST_H = 72;

/** Luma as a grey area, R/G/B as lines; clipped ends marked at the sides. */
function HistogramPanel({ histogram }: { histogram: Histogram | null }) {
  const t = useT();
  const tx = t.review.viewer;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = HIST_W * dpr;
    canvas.height = HIST_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, HIST_W, HIST_H);
    if (!histogram) return;
    // Scale to the tallest bin away from the ends, so a clipped spike at 0 or
    // 255 doesn't flatten the rest (it runs off the top instead).
    let max = 1;
    for (const ch of [histogram.luma, histogram.r, histogram.g, histogram.b]) {
      for (let i = 1; i < 255; i++) max = Math.max(max, ch[i]);
    }
    const x = (i: number) => (i / 255) * HIST_W;
    const y = (n: number) => HIST_H - Math.min(1, n / max) * (HIST_H - 2);
    ctx.beginPath();
    ctx.moveTo(0, HIST_H);
    for (let i = 0; i < 256; i++) ctx.lineTo(x(i), y(histogram.luma[i]));
    ctx.lineTo(HIST_W, HIST_H);
    ctx.closePath();
    ctx.fillStyle = "rgba(228, 235, 229, 0.28)";
    ctx.fill();
    ctx.lineWidth = 1;
    for (const [ch, colour] of [
      [histogram.r, "rgba(255, 90, 90, 0.85)"],
      [histogram.g, "rgba(90, 230, 130, 0.85)"],
      [histogram.b, "rgba(100, 150, 255, 0.85)"],
    ] as [Uint32Array, string][]) {
      ctx.beginPath();
      for (let i = 0; i < 256; i++) {
        if (i === 0) ctx.moveTo(x(i), y(ch[i]));
        else ctx.lineTo(x(i), y(ch[i]));
      }
      ctx.strokeStyle = colour;
      ctx.stroke();
    }
  }, [histogram]);

  const pct = (n: number) => (histogram ? (n / histogram.total) * 100 : 0);
  let under = 0;
  let over = 0;
  if (histogram) {
    for (let i = 0; i <= CLIP_LOW; i++) under += histogram.luma[i];
    for (let i = CLIP_HIGH; i < 256; i++) over += histogram.luma[i];
  }
  return (
    <div className="pv-hist" aria-label={tx.histogramLabel}>
      <canvas ref={canvasRef} style={{ width: HIST_W, height: HIST_H }} />
      <div className="pv-hist__clip">
        <span className={pct(under) >= 1 ? "is-warn" : ""}>
          <Icon name="shadows" /> {tx.percent(pct(under))}
        </span>
        <span className={pct(over) >= 1 ? "is-warn" : ""}>
          {tx.percent(pct(over))} <Icon name="highlights" />
        </span>
      </div>
    </div>
  );
}
