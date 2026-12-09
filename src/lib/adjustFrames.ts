import { adjustKeyString, applyTables, changesTone, toneTables, type Adjust } from "./adjust";
import { frameSize, type Frame } from "./frames";

/** Corrected copies of the last few frames shown (a 2560 px one is about
 * 17 MB), each for the last correction it was shown with. */
const KEEP = 3;
const toned = new Map<object, { key: string; canvas: HTMLCanvasElement }>();

/** The frame with the correction's tone applied (straightening is left to
 * the drawing). Made once per frame and correction. */
export function tonedFrame(frame: Frame, a: Adjust | undefined): Frame | HTMLCanvasElement {
  if (!changesTone(a)) return frame;
  const key = adjustKeyString(a!);
  const hit = toned.get(frame);
  if (hit) toned.delete(frame);
  if (hit?.key === key) {
    toned.set(frame, hit);
    return hit.canvas;
  }
  const { w, h } = frameSize(frame);
  const canvas = hit?.canvas ?? document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || !w || !h) return frame;
  ctx.drawImage(frame, 0, 0);
  const pixels = ctx.getImageData(0, 0, w, h);
  applyTables(pixels.data, toneTables(a!));
  ctx.putImageData(pixels, 0, 0);
  toned.set(frame, { key, canvas });
  for (const old of toned.keys()) {
    if (toned.size <= KEEP) break;
    const gone = toned.get(old)!;
    gone.canvas.width = gone.canvas.height = 0;
    toned.delete(old);
  }
  return canvas;
}
