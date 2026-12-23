import { expect, it } from "vitest";
import { framesAround, pickable } from "./pick";

it("takes the frames around the current one", () => {
  const burst = [10, 11, 12, 13, 14, 15];
  expect(framesAround(burst, 10, 4)).toEqual([10, 11, 12, 13]);
  expect(framesAround(burst, 12, 4)).toEqual([11, 12, 13, 14]);
  expect(framesAround(burst, 15, 4)).toEqual([12, 13, 14, 15]);
  expect(framesAround([4, 5], 5, 4)).toEqual([4, 5]);
  expect(framesAround([], 7, 4)).toEqual([7]);
});

it("always has the current one, and never more than asked", () => {
  for (let n = 1; n < 9; n++) {
    const burst = Array.from({ length: n }, (_, i) => i * 2);
    for (const current of burst) {
      for (let max = 1; max < 6; max++) {
        const out = framesAround(burst, current, max);
        expect(out).toContain(current);
        expect(out).toHaveLength(Math.min(max, n));
      }
    }
  }
});

it("offers the burst and the photos near by, not the hidden ones", () => {
  expect(pickable([5, 6, 7, 8, 9], 5, 100, (i) => i !== 4)).toEqual([2, 3, 5, 6, 7, 8, 9]);
  expect(pickable([], 0, 2, () => true)).toEqual([0, 1]);
  expect(pickable([], 0, 1, () => false)).toEqual([0]);
});
