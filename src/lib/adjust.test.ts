import { describe, expect, it } from "vitest";
import { clampAdjust, cropScale, effectiveAdjust, normalizeAdjust, NO_ADJUST, toneTables } from "./adjust";

describe("tone tables", () => {
  it("change nothing without a correction", () => {
    for (const t of toneTables(NO_ADJUST)) expect([...t]).toEqual([...Array(256).keys()]);
  });

  it("match the export's tables", () => {
    // The same numbers as src-tauri/src/adjust.rs: keep them in step.
    const [r, g, b] = toneTables({ ev: 0.5, temp: 20, tint: -10, contrast: 30, angle: 0 });
    expect([r[64], r[128], r[192]]).toEqual([65, 160, 239]);
    expect([g[64], g[128], g[192]]).toEqual([63, 157, 236]);
    expect([b[64], b[128], b[192]]).toEqual([59, 148, 228]);
  });
});

describe("normalizeAdjust", () => {
  it("holds values in range, on their step, and drops a correction of nothing", () => {
    expect(normalizeAdjust({ ev: 3, temp: -12.4, angle: 0.33, contrast: "x" })).toEqual({
      ev: 1.5,
      temp: -12,
      tint: 0,
      contrast: 0,
      angle: 0.3,
    });
    expect(normalizeAdjust({ ev: 0, angle: 0 })).toBeUndefined();
    expect(normalizeAdjust(null)).toBeUndefined();
    // A photo's own "nothing" stays: it keeps the category's away.
    expect(clampAdjust({ ev: -0.001 })).toEqual(NO_ADJUST);
    expect(effectiveAdjust(NO_ADJUST, { ...NO_ADJUST, ev: 1 })).toEqual({ adjust: NO_ADJUST, own: true });
  });
});

describe("effectiveAdjust", () => {
  it("prefers the photo's own", () => {
    const cat = { ...NO_ADJUST, ev: 0.5 };
    const own = { ...NO_ADJUST, angle: 1 };
    expect(effectiveAdjust(own, cat)).toEqual({ adjust: own, own: true });
    expect(effectiveAdjust(undefined, cat)).toEqual({ adjust: cat, own: false });
  });
});

describe("cropScale", () => {
  it("is 1 when level and smaller when turned, either way", () => {
    expect(cropScale(300, 200, 0)).toBe(1);
    expect(cropScale(300, 200, 5)).toBeCloseTo(cropScale(300, 200, -5));
    expect(cropScale(300, 200, 5)).toBeLessThan(1);
    expect(cropScale(300, 200, 5)).toBeCloseTo(cropScale(200, 300, 5));
  });
});
