import { cropScale, type Adjust } from "../../../lib/adjust";
import { tonedFrame } from "../../../lib/adjustFrames";
import type { OverlayKind, Pixels } from "../../../lib/analysis";
import type { FaceBox } from "../../../lib/faces";
import { frameSize, type Frame } from "../../../lib/frames";
import type { Size, View } from "./geometry";

/** The decoded pictures of one photo, as far as they are here. */
export interface Frames {
  thumb?: Frame;
  preview?: Frame;
  original?: Frame;
}

/** Load the original once the screen shows more detail than the preview has. */
const ORIGINAL_NEEDED_AT = 1.05;
/** Cap the analysis resolution (longest side) for speed. */
const SAMPLE_MAX_SIDE = 1600;
/** Face boxes: violet, so they don't read as peaking (green) or clipping. */
const FACE_STROKE = "#9d8cff";

/** The frame, unless it's missing or a bitmap that has been closed. */
export function usable(f: Frame | undefined): Frame | undefined {
  return f && frameSize(f).w > 0 ? f : undefined;
}

/** Whether the screen shows more detail than the preview has. */
export function needsOriginal(scale: number, dpr: number, preview: Frame | undefined, image: Size): boolean {
  // Preview pixels per original pixel; 1 when there's no preview yet.
  let density = 1;
  if (preview && image.w) {
    const { w, h } = frameSize(preview);
    density = Math.max(w, h) / Math.max(image.w, image.h);
  }
  return scale * dpr > density * ORIGINAL_NEEDED_AT;
}

export interface Picture {
  frames: Frames;
  image: Size;
  view: View;
  orientation?: number | null;
  adjust?: Adjust;
  faces?: FaceBox[];
  /** Overlays that are on, those not made yet left out. */
  overlays: HTMLCanvasElement[];
}

/** Draw the photo and what is over it. The canvas follows its CSS size. */
export function paint(canvas: HTMLCanvasElement, p: Picture) {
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

  const { w, h } = p.image;
  const { scale, offsetX, offsetY } = p.view;
  // The original only once it's needed for detail; the thumb as a stand-in.
  const original = usable(p.frames.original);
  const preview = usable(p.frames.preview);
  const deep = needsOriginal(scale, dpr, p.frames.preview, p.image);
  const frame = (deep && original) || preview || original || usable(p.frames.thumb);
  if (!frame || !w || !h) return;

  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, offsetX * dpr, offsetY * dpr);
  // Pixel-exact when magnifying the original, smooth otherwise.
  ctx.imageSmoothingEnabled = frame !== original || scale < 1;
  ctx.imageSmoothingQuality = "high";
  // A correction: its tone on the frame's pixels, its straightening here
  // (turned about the centre and cut to the frame, as the export does).
  const angle = p.adjust?.angle ?? 0;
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
  drawUpright(ctx, tonedFrame(frame, p.adjust), w, h, p.orientation);
  // Made from the preview at a capped resolution, stretched over the photo.
  for (const overlay of p.overlays) {
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(overlay, 0, 0, w, h);
  }
  if (p.faces?.length) {
    ctx.lineWidth = 2 / scale;
    ctx.strokeStyle = FACE_STROKE;
    for (const [x, y, bw, bh] of p.faces) ctx.strokeRect(x * w, y * h, bw * w, bh * h);
  }
  if (angle) ctx.restore();
}

/** The preview's pixels, upright, at most SAMPLE_MAX_SIDE on the long side. */
export function samplePixels(frame: Frame | undefined, image: Size, orientation?: number | null): Pixels | null {
  const src = usable(frame);
  if (!src || !image.w || !image.h) return null;
  const s = Math.min(1, SAMPLE_MAX_SIDE / Math.max(image.w, image.h));
  const w = Math.max(1, Math.round(image.w * s));
  const h = Math.max(1, Math.round(image.h * s));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.scale(w / image.w, h / image.h);
  drawUpright(ctx, src, image.w, image.h, orientation);
  return { data: ctx.getImageData(0, 0, w, h).data, w, h };
}

/** The overlays that are on, in drawing order. */
export function overlayKinds(on: { peaking: boolean; clipping: boolean }): OverlayKind[] {
  return [...(on.clipping ? (["clipping"] as const) : []), ...(on.peaking ? (["peaking"] as const) : [])];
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
  if (h > w === fh > fw || (orientation !== 6 && orientation !== 8)) {
    ctx.drawImage(frame, 0, 0, w, h);
    return;
  }
  ctx.save();
  if (orientation === 6) {
    // Stored rotated 90 degrees counter-clockwise: turn it clockwise.
    ctx.translate(w, 0);
    ctx.rotate(Math.PI / 2);
  } else {
    ctx.translate(0, h);
    ctx.rotate(-Math.PI / 2);
  }
  ctx.drawImage(frame, 0, 0, h, w);
  ctx.restore();
}
