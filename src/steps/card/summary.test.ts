import { describe, expect, it } from "vitest";
import type { Photo } from "../../types/photo";
import { daysOf, rawCounts, shortPath, spread } from "./summary";

const at = (...times: (string | null)[]): Photo[] =>
  times.map((capturedAt) => ({ baseName: "a", sourceDir: "/", meta: { capturedAt } }));

describe("daysOf", () => {
  it("names one day, a range, and the year only when it is another one", () => {
    expect(daysOf(at("2026-10-15T10:00:00", "2026-10-15T23:59:59"), "en", 2026)).toBe("October 15");
    expect(daysOf(at("2026-10-17T10:00:00", "2026-10-15T10:00:00"), "en", 2026)).toBe("October 15-17");
    expect(daysOf(at("2026-10-15T10:00:00", "2026-10-17T10:00:00"), "pl", 2026)).toBe("15-17 października");
    expect(daysOf(at("2026-10-30T10:00:00", "2026-11-02T10:00:00"), "pl", 2026)).toBe("30 października - 2 listopada");
    expect(daysOf(at("2025-10-20T10:00:00"), "en", 2026)).toBe("October 20, 2025");
    expect(daysOf(at("2020-10-02T10:00:00", "2020-10-20T10:00:00"), "en", 2026)).toBe("October 2-20, 2020");
    expect(daysOf(at("2025-12-31T10:00:00", "2026-01-01T10:00:00"), "en", 2026)).toBe("December 31, 2025 - January 1, 2026");
  });

  it("leaves out photos without a usable time", () => {
    expect(daysOf([], "en", 2026)).toBeNull();
    expect(daysOf(at(null, "0000-00-00T00:00:00", "garbage", "2026-13-01"), "en", 2026)).toBeNull();
    expect(daysOf(at(null, "2026-10-15T10:00:00"), "en", 2026)).toBe("October 15");
  });
});

describe("spread", () => {
  it("takes from the whole list, in order, never one twice", () => {
    for (const size of [0, 1, 2, 5, 6, 7, 11, 12, 13, 100, 6000]) {
      const items = Array.from({ length: size }, (_, i) => i);
      for (let n = 1; n <= 12; n++) {
        const out = spread(items, n);
        expect(out).toHaveLength(Math.min(size, n));
        out.forEach((v, i) => {
          expect(items[v]).toBe(v);
          if (i) expect(v).toBeGreaterThan(out[i - 1]);
        });
      }
    }
  });
});

it("rawCounts and shortPath", () => {
  const p = { baseName: "a", sourceDir: "/" };
  expect(rawCounts([{ ...p, jpgPath: "a" }, { ...p, jpgPath: "a", arwPath: "b" }, { ...p, arwPath: "b" }])).toEqual({ raw: 2, only: 1 });
  expect(shortPath("C:\\Users\\Adam\\Photos\\2026")).toBe("Photos / 2026");
  expect(shortPath("/home/")).toBe("home");
  expect(shortPath("/")).toBe("/");
});
