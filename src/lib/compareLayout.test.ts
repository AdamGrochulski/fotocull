import { expect, it } from "vitest";
import { compareColumns } from "./compareLayout";

it("puts photos beside or under each other by their shape", () => {
  const box = [1120, 640, { bar: 40, gap: 6 }] as const;
  expect(compareColumns([1.5, 1.5], ...box)).toBe(2);
  expect(compareColumns([0.67, 0.67, 0.67], ...box)).toBe(3);
  expect(compareColumns([5, 5], ...box)).toBe(1);
  expect(compareColumns([1.5, 1.5, 1.5, 1.5], ...box)).toBe(2);
});

it("always gives columns the photos can fill", () => {
  for (const ratios of [[], [1.5], [NaN, 0], [Infinity, 1, 2]]) {
    for (const [w, h] of [[0, 0], [10, 10], [1920, 1080], [300, 2000], [NaN, 5]]) {
      const cols = compareColumns(ratios, w, h, { bar: 40, gap: 6 });
      expect(cols).toBeGreaterThanOrEqual(1);
      expect(cols).toBeLessThanOrEqual(Math.max(1, ratios.length));
    }
  }
});
