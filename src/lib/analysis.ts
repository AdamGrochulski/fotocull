/**
 * Looking at a photo's pixels: focus peaking, clipped highlights and shadows,
 * and the histogram. All come from one sample of the decoded preview, made
 * after the photo is on screen, and are kept for the last few photos so
 * stepping back and forth doesn't redo the work.
 */

/** Pixels at or above / at or below these luma values count as clipped (as
 * in the backend's exposure check). */
export const CLIP_HIGH = 250;
export const CLIP_LOW = 5;
/** Sobel gradient magnitude above which a pixel counts as a focused edge. */
export const PEAK_THRESHOLD = 52;

/** Luma the way the backend computes it, 0-255. */
export function luma(r: number, g: number, b: number): number {
  return (77 * r + 150 * g + 29 * b) >> 8;
}

/** RGBA pixels of a picture. */
export interface Pixels {
  data: Uint8ClampedArray;
  w: number;
  h: number;
}

export interface Histogram {
  r: Uint32Array;
  g: Uint32Array;
  b: Uint32Array;
  luma: Uint32Array;
  /** Pixels counted. */
  total: number;
}

export function histogramOf({ data }: Pixels): Histogram {
  const r = new Uint32Array(256);
  const g = new Uint32Array(256);
  const b = new Uint32Array(256);
  const l = new Uint32Array(256);
  for (let p = 0; p < data.length; p += 4) {
    r[data[p]]++;
    g[data[p + 1]]++;
    b[data[p + 2]]++;
    l[luma(data[p], data[p + 1], data[p + 2])]++;
  }
  return { r, g, b, luma: l, total: data.length / 4 };
}

/** Red where highlights are blown, blue where shadows are crushed. */
export function clippingMask({ data, w, h }: Pixels): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let p = 0; p < data.length; p += 4) {
    const y = luma(data[p], data[p + 1], data[p + 2]);
    if (y >= CLIP_HIGH) {
      out[p] = 255;
      out[p + 1] = 40;
      out[p + 2] = 40;
      out[p + 3] = 220;
    } else if (y <= CLIP_LOW) {
      out[p] = 40;
      out[p + 1] = 110;
      out[p + 2] = 255;
      out[p + 3] = 220;
    }
  }
  return out;
}

/** Green where edges are sharp (Sobel on luma). */
export function peakingMask({ data, w, h }: Pixels): Uint8ClampedArray {
  const y = new Float32Array(w * h);
  for (let i = 0, p = 0; i < y.length; i++, p += 4) {
    y[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  }
  const out = new Uint8ClampedArray(w * h * 4);
  for (let row = 1; row < h - 1; row++) {
    for (let x = 1; x < w - 1; x++) {
      const i = row * w + x;
      const gx =
        -y[i - w - 1] - 2 * y[i - 1] - y[i + w - 1] + y[i - w + 1] + 2 * y[i + 1] + y[i + w + 1];
      const gy =
        -y[i - w - 1] - 2 * y[i - w] - y[i - w + 1] + y[i + w - 1] + 2 * y[i + w] + y[i + w + 1];
      const mag = Math.hypot(gx, gy);
      if (mag >= PEAK_THRESHOLD) {
        const p = i * 4;
        out[p] = 61; // --fc-peak 3ddc84, the camera-style peaking green
        out[p + 1] = 220;
        out[p + 2] = 132;
        out[p + 3] = Math.min(255, 140 + (mag - PEAK_THRESHOLD));
      }
    }
  }
  return out;
}

/** A small least-recently-used map. */
export class Lru<V> {
  private map = new Map<string, V>();
  constructor(private capacity: number) {}

  get(key: string): V | undefined {
    const v = this.map.get(key);
    if (v !== undefined) {
      this.map.delete(key);
      this.map.set(key, v);
    }
    return v;
  }

  set(key: string, value: V) {
    this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.capacity) {
      this.map.delete(this.map.keys().next().value as string);
    }
  }
}

export type OverlayKind = "peaking" | "clipping";

// Overlays are canvases the size of the sample (a few MB each): keep few.
const overlays = new Lru<HTMLCanvasElement>(8);
const histograms = new Lru<Histogram>(256);
/** The last sample, shared by the overlays and the histogram of one photo. */
let lastSample: { key: string; pixels: Pixels } | null = null;

function sampleOf(key: string, take: () => Pixels | null): Pixels | null {
  if (lastSample?.key === key) return lastSample.pixels;
  const pixels = take();
  if (pixels) lastSample = { key, pixels };
  return pixels;
}

/** An overlay already made for the photo `key`. */
export function peekOverlay(key: string, kind: OverlayKind): HTMLCanvasElement | undefined {
  return overlays.get(`${kind}:${key}`);
}

/** The overlay for photo `key`, made from `take()` (its preview's pixels) if needed. */
export function overlayFor(
  key: string,
  kind: OverlayKind,
  take: () => Pixels | null,
): HTMLCanvasElement | null {
  const ready = peekOverlay(key, kind);
  if (ready) return ready;
  const px = sampleOf(key, take);
  if (!px) return null;
  const mask = kind === "peaking" ? peakingMask(px) : clippingMask(px);
  const canvas = document.createElement("canvas");
  canvas.width = px.w;
  canvas.height = px.h;
  canvas.getContext("2d")!.putImageData(new ImageData(mask, px.w, px.h), 0, 0);
  overlays.set(`${kind}:${key}`, canvas);
  return canvas;
}

export function peekHistogram(key: string): Histogram | undefined {
  return histograms.get(key);
}

export function histogramFor(key: string, take: () => Pixels | null): Histogram | null {
  const ready = histograms.get(key);
  if (ready) return ready;
  const px = sampleOf(key, take);
  if (!px) return null;
  const h = histogramOf(px);
  histograms.set(key, h);
  return h;
}
