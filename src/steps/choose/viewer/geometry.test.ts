import { describe, expect, it } from "vitest";
import { fitView, fromShared, isZoomed, keepInside, MAX_SCALE, toShared, zoomAt } from "./geometry";

const box = { w: 900, h: 500 };
const image = { w: 6000, h: 4000 };

describe("the photo on the canvas", () => {
  it("fits whole and centred", () => {
    const v = fitView(image, box);
    expect(v.scale).toBe(0.125);
    expect([v.offsetX, v.offsetY]).toEqual([75, 0]);
    expect(isZoomed(v)).toBe(false);
  });

  it("zooms around the pointer, within limits", () => {
    const v = fitView(image, box);
    for (const [x, y, f] of [[0, 0, 2], [450, 250, 8], [899, 499, 1.3], [200, 100, 1000], [200, 100, 1e-6]]) {
      const z = zoomAt(v, x, y, f);
      expect((x - z.offsetX) / z.scale).toBeCloseTo((x - v.offsetX) / v.scale, 6);
      expect((y - z.offsetY) / z.scale).toBeCloseTo((y - v.offsetY) / v.scale, 6);
      expect(z.scale).toBeGreaterThanOrEqual(v.fit);
      expect(z.scale).toBeLessThanOrEqual(MAX_SCALE);
    }
  });

  it("is never moved out of sight", () => {
    for (const offset of [-1e6, -100, 0, 1e6]) {
      const v = keepInside({ ...fitView(image, box), scale: 1, offsetX: offset, offsetY: offset }, image, box);
      expect(v.offsetX).toBeLessThan(box.w / 2);
      expect(v.offsetX + image.w).toBeGreaterThan(box.w / 2);
      expect(v.offsetY).toBeLessThan(box.h / 2);
      expect(v.offsetY + image.h).toBeGreaterThan(box.h / 2);
    }
  });

  it("carries zoom and place to another photo and back", () => {
    const v = zoomAt(fitView(image, box), 700, 100, 5);
    const back = fromShared(toShared(v, image, box), image, box);
    for (const k of ["scale", "fit", "offsetX", "offsetY"] as const) expect(back[k]).toBeCloseTo(v[k], 6);
  });
});
