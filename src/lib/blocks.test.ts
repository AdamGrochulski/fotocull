import { describe, expect, it } from "vitest";
import { blockLabel, layoutGrid, moveRows, rowAt, timeBlocks } from "./blocks";

const min = (m: number) => m * 60_000;

describe("time blocks", () => {
  it("splits where no photo was taken for the gap", () => {
    const { of, blocks } = timeBlocks([min(0), min(5), min(70), min(71), min(200)], 60);
    expect(of).toEqual([0, 0, 1, 1, 2]);
    expect(blocks.map((b) => [b.first, b.last, b.startMs, b.endMs])).toEqual([
      [0, 1, min(0), min(5)],
      [2, 3, min(70), min(71)],
      [4, 4, min(200), min(200)],
    ]);
  });

  it("keeps photos without a time, and earlier times, in the block they're in", () => {
    const { of } = timeBlocks([undefined, min(0), undefined, min(-30), min(10), min(100)], 60);
    expect(of).toEqual([0, 0, 0, 0, 0, 1]);
  });

  it("a gap of exactly the setting splits, and nothing at all is one block", () => {
    expect(timeBlocks([0, min(30)], 30).of).toEqual([0, 1]);
    expect(timeBlocks([undefined, undefined], 30).blocks).toHaveLength(1);
    expect(timeBlocks([], 30).blocks).toHaveLength(0);
  });
});

describe("grid layout", () => {
  const blocks = [0, 0, 0, 0, 0, 1, 1, 2];
  const layout = layoutGrid(8, 3, 100, 40, (p) => blocks[p]);

  it("starts each block on its own row under a header", () => {
    expect(layout.rows).toEqual([
      { top: 0, head: 0 },
      { top: 40, from: 0, to: 3 },
      { top: 140, from: 3, to: 5 },
      { top: 240, head: 1 },
      { top: 280, from: 5, to: 7 },
      { top: 380, head: 2 },
      { top: 420, from: 7, to: 8 },
    ]);
    expect(layout.height).toBe(520);
    expect(layout.rowOf).toEqual([1, 1, 1, 2, 2, 4, 4, 6]);
  });

  it("without blocks it is plain rows", () => {
    const plain = layoutGrid(5, 2, 100, 40, () => undefined);
    expect(plain.rows).toEqual([
      { top: 0, from: 0, to: 2 },
      { top: 100, from: 2, to: 4 },
      { top: 200, from: 4, to: 5 },
    ]);
  });

  it("finds the row at a scroll position", () => {
    expect(rowAt(layout.rows, 0, 100, 40)).toBe(0);
    expect(rowAt(layout.rows, 45, 100, 40)).toBe(1);
    expect(rowAt(layout.rows, 250, 100, 40)).toBe(3);
    expect(rowAt(layout.rows, 10_000, 100, 40)).toBe(6);
  });

  it("moves up and down by tile rows, over headers, keeping the column", () => {
    expect(moveRows(layout, 2, 1)).toBe(4); // short row: its last tile
    expect(moveRows(layout, 4, 1)).toBe(6);
    expect(moveRows(layout, 6, 1)).toBe(7);
    expect(moveRows(layout, 7, -2)).toBe(3);
    expect(moveRows(layout, 0, -1)).toBe(0);
    expect(moveRows(layout, 1, 10)).toBe(7);
  });
});

describe("block labels", () => {
  const at = (s: string) => Date.parse(`${s}Z`);
  it("one day, or both days past midnight, and nothing without a time", () => {
    expect(blockLabel({ first: 0, last: 1, startMs: at("2026-12-05T10:02"), endMs: at("2026-12-05T11:40") }, "en-GB")).toBe(
      "Sat 5 Dec, 10:02-11:40",
    );
    expect(blockLabel({ first: 0, last: 1, startMs: at("2026-12-05T22:10"), endMs: at("2026-12-06T01:30") }, "en-GB")).toBe(
      "Sat 5 Dec 22:10 - Sun 6 Dec 01:30",
    );
    expect(blockLabel({ first: 0, last: 0 }, "en")).toBeUndefined();
  });
});
