import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { useT } from "../../../i18n";
import { adjustKeyString, type Adjust } from "../../../lib/adjust";
import { histogramFor, overlayFor, peekHistogram, peekOverlay, type Histogram } from "../../../lib/analysis";
import type { FaceBox } from "../../../lib/faces";
import { originalFrames, previewFrames, thumbFrames } from "../../../lib/frames";
import {
  fitScale,
  fitView,
  fromShared,
  isZoomed,
  keepInside,
  toShared,
  zoomAt,
  type SharedView,
  type Size,
  type View,
} from "./geometry";
import { needsOriginal, overlayKinds, paint, samplePixels, usable, type Frames } from "./paint";
import "./PhotoViewer.css";

export interface PhotoViewerProps {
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
  /** Base name, read aloud. */
  label: string;
  /** Keep zoom and position when the photo changes (to compare a burst). */
  lockView?: boolean;
  /** The single view, whose zoom the lock remembers. Compare must not. */
  lockable?: boolean;
  /** Viewers sharing a group follow each other's zoom and pan (compare). */
  syncGroup?: string;
  /** Green where edges are sharp. */
  peaking: boolean;
  /** Red where highlights are blown, blue where shadows are crushed. */
  clipping: boolean;
  /** Face boxes to outline (shares of the upright picture). */
  faces?: FaceBox[];
  /** A JPG correction to show, live (none: the photo as it is). */
  adjust?: Adjust;
  /** Wanted when given: the histogram, null until it is counted. */
  onHistogram?: (h: Histogram | null) => void;
  /** The preview file didn't load (removed from the cache, say). */
  onPreviewFailed?: () => void;
  /** In place of a photo that didn't load. */
  failed: ReactNode;
  /** Words in the corner, beside the zoom. */
  note?: ReactNode;
  ref?: Ref<PhotoViewerHandle>;
}

/** For the keys and the menu. */
export interface PhotoViewerHandle {
  fit: () => void;
  actual: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

const ZOOM_STEP = 1.2;
/** Dwelling on a photo this long pre-decodes its original for a quick zoom. */
const ORIGINAL_DWELL_MS = 900;
/** Say that it loads only if the photo takes longer than this to appear. */
const LOADING_DELAY_MS = 180;

/** View shared across photos while the zoom is locked. */
const locked: SharedView = { scale: 0, cx: 0.5, cy: 0.5 };

/** Synced viewers (compare): each group's members get every user move. */
const syncGroups = new Map<string, Set<(v: SharedView, from: symbol) => void>>();

/**
 * The photo on a canvas: whole, at 100%, zoomed at the pointer with the wheel,
 * moved by dragging.
 *
 * It stays mounted while the photo changes: the next photo's decoded preview
 * usually sits in the frame cache already, so switching is a redraw. Until it
 * arrives the thumbnail is drawn scaled up, so the right photo is on screen at
 * once, never the previous one. The original is decoded only for deep zoom.
 */
export function PhotoViewer(props: PhotoViewerProps) {
  const { previewSrc, thumbSrc, originalSrc, width, height, label, syncGroup, peaking, clipping, faces } = props;
  const t = useT().choose.viewer;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Drawing and pointer handlers read the latest props here, so they never change.
  const latest = useRef(props);
  latest.current = props;

  const frames = useRef<Frames>({});
  // Coordinate space = upright original size, so frames of any resolution
  // swap in without moving the view.
  const image = useRef<Size>({ w: 0, h: 0 });
  const view = useRef<View>({ scale: 1, offsetX: 0, offsetY: 0, fit: 1 });
  const drag = useRef<{ x: number; y: number } | null>(null);

  const [ready, setReady] = useState(false);
  const readyRef = useRef(false);
  readyRef.current = ready;
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState(false);
  /** Per cent of the original's pixels, while zoomed. */
  const [zoom, setZoom] = useState<number | null>(null);

  const box = (): Size => ({ w: canvasRef.current?.clientWidth ?? 0, h: canvasRef.current?.clientHeight ?? 0 });

  // --- drawing -------------------------------------------------------------
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const p = latest.current;
    const key = p.previewSrc;
    const kinds = key ? overlayKinds(p) : [];
    const overlays = kinds.map((k) => peekOverlay(key!, k)).filter((o) => o !== undefined);
    paint(canvas, {
      frames: frames.current,
      image: image.current,
      view: view.current,
      orientation: p.orientation,
      adjust: p.adjust,
      faces: p.faces,
      overlays,
    });
    if (overlays.length < kinds.length || (p.onHistogram && key && !peekHistogram(key))) analyzeSoon();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Analysis runs after the photo is drawn, so moving on never waits for it.
  const analyzing = useRef<string | null>(null);
  function analyzeSoon() {
    const key = latest.current.previewSrc;
    if (!key || analyzing.current === key || !usable(frames.current.preview)) return;
    analyzing.current = key;
    window.setTimeout(() => {
      analyzing.current = null;
      const p = latest.current;
      if (p.previewSrc !== key) return;
      const sample = () => samplePixels(frames.current.preview, image.current, p.orientation);
      let made = false;
      for (const kind of overlayKinds(p)) {
        if (!peekOverlay(key, kind)) made = !!overlayFor(key, kind, sample) || made;
      }
      p.onHistogram?.(histogramFor(key, sample));
      if (made) draw();
    }, 0);
  }

  const adjustKey = props.adjust ? adjustKeyString(props.adjust) : "";
  useEffect(() => draw(), [faces, adjustKey, peaking, clipping, draw]);

  // Opened: show it, or count it first.
  const wantsHistogram = !!props.onHistogram;
  useEffect(() => {
    if (!wantsHistogram) return;
    latest.current.onHistogram?.((previewSrc && peekHistogram(previewSrc)) || null);
    draw();
  }, [wantsHistogram, previewSrc, draw]);

  // --- view ------------------------------------------------------------------
  const syncId = useRef(Symbol("viewer"));

  // `publish`: the user moved this view, so synced viewers should follow.
  const applyView = useCallback(
    (next: View, publish = false) => {
      const b = box();
      const known = image.current.w > 0 && b.w > 0;
      const v = known ? keepInside(next, image.current, b) : next;
      view.current = v;
      if (known) {
        const shared = toShared(v, image.current, b);
        if (latest.current.lockable) Object.assign(locked, shared);
        const group = latest.current.syncGroup && syncGroups.get(latest.current.syncGroup);
        if (publish && group) group.forEach((follow) => follow(shared, syncId.current));
      }
      setZoom(isZoomed(v) ? Math.round(v.scale * 100) : null);
      if (needsOriginal(v.scale, window.devicePixelRatio || 1, frames.current.preview, image.current)) loadOriginal();
      draw();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draw],
  );

  const fitToView = useCallback(
    (publish = false) => {
      if (image.current.w && canvasRef.current) applyView(fitView(image.current, box()), publish);
    },
    [applyView],
  );

  /** Show `v` (from the lock or a synced viewer) in this viewer's own size. */
  const applyShared = useCallback(
    (v: SharedView) => {
      if (image.current.w && canvasRef.current && v.scale) applyView(fromShared(v, image.current, box()));
    },
    [applyView],
  );

  const zoomBy = useCallback(
    (x: number, y: number, factor: number) => {
      const next = zoomAt(view.current, x, y, factor);
      if (next.scale !== view.current.scale) applyView(next, true);
    },
    [applyView],
  );

  // Join the sync group: follow moves made in the other viewers.
  useEffect(() => {
    if (!syncGroup) return;
    const follow = (v: SharedView, from: symbol) => {
      if (from !== syncId.current) applyShared(v);
    };
    const group = syncGroups.get(syncGroup) ?? new Set();
    syncGroups.set(syncGroup, group);
    group.add(follow);
    return () => void group.delete(follow);
  }, [syncGroup, applyShared]);

  // --- original (deep zoom) ------------------------------------------------
  const loadingOriginal = useRef<string | null>(null);
  function loadOriginal() {
    const src = latest.current.originalSrc;
    if (!src || frames.current.original || loadingOriginal.current === src) return;
    loadingOriginal.current = src;
    originalFrames
      .load(src)
      .then((frame) => {
        if (latest.current.originalSrc !== src) return;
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
    loadingOriginal.current = null;

    const size = { w: width ?? 0, h: height ?? 0 };
    const sameSize = image.current.w === size.w && image.current.h === size.h;
    image.current = size;
    frames.current = {
      thumb: thumbSrc ? thumbFrames.peek(thumbSrc) : undefined,
      preview: previewSrc ? previewFrames.peek(previewSrc) : undefined,
      original: originalSrc ? originalFrames.peek(originalSrc) : undefined,
    };
    if (size.w && size.h) {
      if (latest.current.lockView && sameSize && locked.scale) applyShared({ ...locked });
      else fitToView();
    }

    const hasSomething = () => !!(frames.current.preview || frames.current.thumb);
    setReady(hasSomething());
    setSlow(false);
    const slowTimer = window.setTimeout(() => !cancelled && !hasSomething() && setSlow(true), LOADING_DELAY_MS);
    const arrived = (kind: "thumb" | "preview") => (f: NonNullable<Frames["thumb"]>) => {
      if (cancelled) return;
      frames.current[kind] = f;
      setReady(true);
      setSlow(false);
      draw();
    };
    if (thumbSrc && !frames.current.thumb) thumbFrames.load(thumbSrc).then(arrived("thumb")).catch(() => {});
    if (previewSrc && !frames.current.preview) {
      previewFrames
        .load(previewSrc)
        .then(arrived("preview"))
        .catch(() => {
          if (cancelled) return;
          setError(true);
          latest.current.onPreviewFailed?.();
        });
    }

    // Dwelling on a photo: pre-decode its original so zooming in is instant.
    const dwell = window.setTimeout(() => !cancelled && loadOriginal(), ORIGINAL_DWELL_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(slowTimer);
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

  // Another size (the window, the right column): a whole photo stays whole, a
  // zoomed one keeps its scale.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let last = box();
    const ro = new ResizeObserver(() => {
      const now = box();
      // Already drawn at this size when the photo changed.
      const drawn = now.w === last.w && now.h === last.h && view.current.fit === fitScale(image.current, now);
      last = now;
      if (!image.current.w || drawn) return;
      if (isZoomed(view.current)) applyView({ ...view.current, fit: fitScale(image.current, now) });
      else fitToView();
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [fitToView, applyView]);

  useImperativeHandle(props.ref, () => {
    const centred = (factor: number) => zoomBy(box().w / 2, box().h / 2, factor);
    return {
      fit: () => fitToView(true),
      actual: () => centred(1 / view.current.scale),
      zoomIn: () => centred(ZOOM_STEP),
      zoomOut: () => centred(1 / ZOOM_STEP),
    };
  }, [fitToView, zoomBy]);

  // --- pointer interaction -------------------------------------------------
  // React registers wheel listeners as passive, where preventDefault is
  // ignored (and Ctrl+wheel would zoom the whole page), so attach it natively.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    function onWheel(e: WheelEvent) {
      e.preventDefault();
      if (!readyRef.current) return;
      const rect = canvas!.getBoundingClientRect();
      zoomBy(e.clientX - rect.left, e.clientY - rect.top, e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
    }
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [zoomBy]);

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!ready) return;
    drag.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setAttribute("data-dragging", "");
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!drag.current) return;
    const v = view.current;
    const [dx, dy] = [e.clientX - drag.current.x, e.clientY - drag.current.y];
    drag.current = { x: e.clientX, y: e.clientY };
    applyView({ ...v, offsetX: v.offsetX + dx, offsetY: v.offsetY + dy }, true);
  }
  function onPointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    drag.current = null;
    e.currentTarget.removeAttribute("data-dragging");
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  }
  /** Between the whole photo and 100% at this place. */
  function onDoubleClick(e: React.MouseEvent) {
    if (!ready) return;
    const rect = canvasRef.current!.getBoundingClientRect();
    if (view.current.scale > view.current.fit * 1.05) fitToView(true);
    else zoomBy(e.clientX - rect.left, e.clientY - rect.top, 1 / view.current.scale);
  }

  const visible = ready && !error;
  return (
    <div className="viewer">
      <canvas
        ref={canvasRef}
        className="viewer__canvas"
        style={{ visibility: visible ? "visible" : "hidden" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
        role="img"
        aria-label={t.photo(label)}
      />
      {error ? props.failed : !ready && slow && <div className="viewer__message">{t.loading}</div>}
      {visible && (zoom !== null || props.note) && (
        <div className="viewer__corner">
          {zoom !== null && (
            <button type="button" onClick={() => fitToView(true)} title={t.fitTitle}>
              {zoom}%
            </button>
          )}
          {props.note}
        </div>
      )}
    </div>
  );
}
