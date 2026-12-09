/**
 * Decoded-image cache for the viewer. Photos are decoded off the main thread
 * into `ImageBitmap`s ahead of time, so flipping to the next photo is a canvas
 * redraw instead of a load + decode. Memory is bounded explicitly: previews
 * are ~17 MB decoded, originals ~96 MB, so far fewer originals are kept.
 *
 * Evicted bitmaps are closed to free memory at once, so a viewer that is
 * drawing a frame pins it (`acquire`/`release`): pinned frames are never
 * evicted, even when more viewers are open than the cache holds (compare).
 */

/** Anything the canvas can draw. */
export type Frame = ImageBitmap | HTMLImageElement;

class FrameCache {
  private frames = new Map<string, Frame>();
  private pending = new Map<string, Promise<Frame>>();
  private pins = new Map<string, number>();

  constructor(private capacity: number) {}

  /** Keep `url` decoded while it's on screen (it may still be loading). */
  acquire(url: string) {
    this.pins.set(url, (this.pins.get(url) ?? 0) + 1);
  }

  /** The viewer moved on: `url` may be evicted again. */
  release(url: string) {
    const n = (this.pins.get(url) ?? 0) - 1;
    if (n > 0) this.pins.set(url, n);
    else this.pins.delete(url);
    this.evict();
  }

  /** A decoded frame if it's ready, without waiting. Refreshes its LRU slot. */
  peek(url: string): Frame | undefined {
    const f = this.frames.get(url);
    if (f) {
      this.frames.delete(url);
      this.frames.set(url, f);
    }
    return f;
  }

  /** Decode (once) and cache the image at `url`. */
  load(url: string): Promise<Frame> {
    const ready = this.peek(url);
    if (ready) return Promise.resolve(ready);
    const inflight = this.pending.get(url);
    if (inflight) return inflight;

    const p = decode(url)
      .then((frame) => {
        this.frames.set(url, frame);
        this.evict();
        return frame;
      })
      .finally(() => this.pending.delete(url));
    this.pending.set(url, p);
    return p;
  }

  /** Keep these decoded (most important first); errors are ignored. */
  prefetch(urls: string[]) {
    for (const url of urls) void this.load(url).catch(() => {});
  }

  /** Drop least recently used frames over capacity, skipping pinned ones. */
  private evict() {
    for (const [url, frame] of this.frames) {
      if (this.frames.size <= this.capacity) break;
      if (this.pins.has(url)) continue;
      this.frames.delete(url);
      if ("close" in frame) frame.close();
    }
  }
}

async function decode(url: string): Promise<Frame> {
  if (typeof createImageBitmap === "function") {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await createImageBitmap(await res.blob());
    } catch {
      // Fall through to <img>, which every webview can decode.
    }
  }
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  await img.decode();
  return img;
}

/** Previews of the photo on screen and its neighbours. */
export const previewFrames = new FrameCache(16);
/** Thumbnails, used as an instant placeholder while a preview decodes. */
export const thumbFrames = new FrameCache(400);
/** Full-resolution originals, only for zooming past the preview's detail. */
export const originalFrames = new FrameCache(2);

/** Natural size of a frame (0 x 0 once a bitmap is closed). */
export function frameSize(f: Frame | HTMLCanvasElement): { w: number; h: number } {
  return f instanceof HTMLImageElement
    ? { w: f.naturalWidth, h: f.naturalHeight }
    : { w: f.width, h: f.height };
}
