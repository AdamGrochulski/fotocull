import { describe, expect, it } from "vitest";
import { CLIP_HIGH, CLIP_LOW, Lru, clippingMask, histogramOf, luma, peakingMask } from "./analysis";

function pixels(rgb: [number, number, number][], w: number, h: number) {
  const data = new Uint8ClampedArray(w * h * 4);
  rgb.forEach(([r, g, b], i) => data.set([r, g, b, 255], i * 4));
  return { data, w, h };
}

describe("luma", () => {
  it("matches the backend's integer formula", () => {
    expect(luma(255, 255, 255)).toBe(255);
    expect(luma(0, 0, 0)).toBe(0);
    expect(luma(255, 0, 0)).toBe(76);
  });
});

describe("histogramOf", () => {
  it("counts every channel and luma", () => {
    const h = histogramOf(pixels([[0, 0, 0], [255, 255, 255], [255, 0, 0]], 3, 1));
    expect(h.total).toBe(3);
    expect(h.r[255]).toBe(2);
    expect(h.g[0]).toBe(2);
    expect(h.luma[0]).toBe(1);
    expect(h.luma[255]).toBe(1);
  });
});

describe("clippingMask", () => {
  it("marks blown highlights red and crushed shadows blue, with the backend's limits", () => {
    const m = clippingMask(
      pixels([[CLIP_HIGH, CLIP_HIGH, CLIP_HIGH], [CLIP_LOW, CLIP_LOW, CLIP_LOW], [128, 128, 128]], 3, 1),
    );
    expect([...m.slice(0, 4)]).toEqual([255, 40, 40, 220]);
    expect([...m.slice(4, 8)]).toEqual([40, 110, 255, 220]);
    expect(m[11]).toBe(0);
  });
});

describe("peakingMask", () => {
  it("lights up a hard edge and leaves flat areas alone", () => {
    const w = 6;
    const h = 3;
    const rows: [number, number, number][] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rows.push(x < 3 ? [0, 0, 0] : [255, 255, 255]);
    const m = peakingMask(pixels(rows, w, h));
    const alpha = (x: number, y: number) => m[(y * w + x) * 4 + 3];
    expect(alpha(2, 1)).toBeGreaterThan(0);
    expect(alpha(1, 1)).toBe(0);
  });
});

describe("Lru", () => {
  it("drops the least recently used entry", () => {
    const lru = new Lru<number>(2);
    lru.set("a", 1);
    lru.set("b", 2);
    lru.get("a");
    lru.set("c", 3);
    expect(lru.get("b")).toBeUndefined();
    expect(lru.get("a")).toBe(1);
    expect(lru.get("c")).toBe(3);
  });
});
