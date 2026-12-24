import { describe, expect, it } from "vitest";
import { markerAt, photoAt, segments, type Mark } from "./sessionLine";

/** Repeatable numbers in 0..1. */
function random(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
const MARKS: Mark[] = ["open", "keep", "reject"];

describe("segments", () => {
  it("has nothing for no photos or no room", () => {
    expect(segments([], 800)).toEqual([]);
    for (const w of [0, -5, NaN]) expect(segments(["open"], w)).toEqual([]);
  });

  it("gives every photo its own while there is room", () => {
    expect(segments(["keep", "reject", "open", "open"], 40)).toEqual([
      { x: 0, w: 9, mark: "keep" },
      { x: 10, w: 9, mark: "reject" },
      { x: 20, w: 9, mark: "open" },
      { x: 30, w: 9, mark: "open" },
    ]);
  });

  it("joins like neighbours when gaps don't fit", () => {
    expect(segments(["keep", "keep", "open"], 6)).toEqual([
      { x: 0, w: 4, mark: "keep" },
      { x: 4, w: 2, mark: "open" },
    ]);
  });

  it("shows a group as open while one of it waits, then kept if any is", () => {
    const one = (...marks: Mark[]) => segments(marks, 1)[0].mark;
    expect(one("keep", "open", "reject")).toBe("open");
    expect(one("reject", "keep")).toBe("keep");
    expect(one("reject", "reject")).toBe("reject");
  });

  it("covers the line in order, without overlaps, at any size", () => {
    const next = random(7);
    for (let k = 0; k < 300; k++) {
      const n = 1 + Math.floor(next() * 6000);
      const width = 1 + next() * 2000;
      const marks = Array.from({ length: n }, () => MARKS[Math.floor(next() * 3)]);
      const out = segments(marks, width);
      let at = 0;
      for (const s of out) {
        expect(s.w).toBeGreaterThan(0);
        expect(s.x - at).toBeGreaterThanOrEqual(0);
        expect(s.x - at).toBeLessThanOrEqual(1);
        at = s.x + s.w;
      }
      expect(at).toBeLessThanOrEqual(width);
      expect(Math.floor(width) - at).toBeLessThanOrEqual(1);
      expect(out.length).toBeLessThanOrEqual(Math.min(n, Math.floor(width)));
    }
  });
});

describe("photoAt and markerAt", () => {
  it("stay in range", () => {
    expect(photoAt(10, 0, 5)).toBeUndefined();
    expect(photoAt(10, 100, 0)).toBeUndefined();
    expect(photoAt(-3, 100, 5)).toBe(0);
    expect(photoAt(100, 100, 5)).toBe(4);
  });

  it("agree: the middle of a photo's place leads to it", () => {
    const next = random(3);
    for (let k = 0; k < 500; k++) {
      const count = 1 + Math.floor(next() * 6000);
      const width = 1 + next() * 2000;
      const pos = Math.floor(next() * count);
      expect(photoAt(((pos + 0.5) * width) / count, width, count)).toBe(pos);
      const m = markerAt(pos, count, width);
      expect(m.x).toBeGreaterThanOrEqual(0);
      expect(m.x + m.w).toBeLessThanOrEqual(width);
      expect(m.w).toBeGreaterThanOrEqual(Math.min(3, width));
    }
  });
});
