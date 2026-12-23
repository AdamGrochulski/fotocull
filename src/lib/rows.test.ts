import { describe, expect, it } from "vitest";
import { centreOf, DEFAULT_RATIO, isTiles, layoutRows, moveByRows, rowAtY, rowHeightFor, startOf, STRETCH_MAX, type TileRow } from "./rows";

const options = { rowHeight: 100, gap: 6, headHeight: 30, sectionGap: 10 };
const lay = (ratios: number[], width: number) => layoutRows([{ ratios, bare: true }], width, options);

describe("layoutRows", () => {
  it("has nothing for no photos or no room", () => {
    expect(layoutRows([], 800, options)).toEqual({ rows: [], rowOf: [], height: 0 });
    expect(lay([], 800).rows).toEqual([]);
    for (const w of [0, -5, NaN]) expect(lay([1.5], w).rows).toEqual([]);
  });

  it("leaves one photo in its own size", () => {
    expect(lay([1.5], 800)).toEqual({
      rows: [{ top: 0, height: 100, from: 0, to: 1, left: [0], width: [150] }],
      rowOf: [0],
      height: 100,
    });
  });

  it("fills full rows to the edge and leaves the last one", () => {
    const { rows, height } = lay([1.5, 1.5, 1.5, 1.5], 480);
    expect(rows).toEqual([
      { top: 0, height: 100, from: 0, to: 3, left: [0, 162, 324], width: [156, 156, 156] },
      { top: 106, height: 100, from: 3, to: 4, left: [0], width: [150] },
    ]);
    expect(height).toBe(206);
  });

  it("puts headings above sections and skips empty ones", () => {
    const { rows, rowOf, height } = layoutRows([{ ratios: [1] }, { ratios: [] }, { ratios: [1, 1] }], 800, options);
    expect(rows.map((r) => [r.top, isTiles(r) ? [r.from, r.to] : r.section])).toEqual([
      [0, 0],
      [30, [0, 1]],
      [146, 2],
      [176, [1, 3]],
    ]);
    expect(rowOf).toEqual([1, 3, 3]);
    expect(height).toBe(276);
  });

  it("adds room under the pictures without widening them", () => {
    const { rows, height } = layoutRows([{ ratios: [1.5, 1.5, 1.5], bare: true }], 320, { ...options, foot: 5 });
    expect(rows.map((r) => [r.top, r.height, (r as TileRow).width])).toEqual([
      [0, 105, [157, 157]],
      [111, 105, [150]],
    ]);
    expect(height).toBe(216);
  });

  it("takes proportions that make no sense for a usual frame", () => {
    for (const r of [0, -1, NaN, Infinity]) expect((lay([r], 800).rows[0] as TileRow).width).toEqual([DEFAULT_RATIO * 100]);
  });

  it("keeps a panorama inside a narrow box", () => {
    const { rows } = lay([100, 1.5], 120);
    expect(rows.map((r) => (r as TileRow).width)).toEqual([[120], [120]]);
  });
});

/** Numbers that look random and are the same every time. */
function numbers(seed: number) {
  let x = seed;
  return () => (x = (x * 48271) % 2147483647) / 2147483647;
}

describe("layoutRows, for any photos and width", () => {
  const cases = Array.from({ length: 200 }, (_, k) => {
    const next = numbers(k + 1);
    const ratio = () => [1.5, 1.5, 2 / 3, 1, 16 / 9, 0.1 + next() * 6][Math.floor(next() * 6)];
    const sections = Array.from({ length: Math.floor(next() * 5) }, () => ({
      ratios: Array.from({ length: Math.floor(next() * 40) }, ratio),
      bare: next() < 0.3,
    }));
    return { sections, width: Math.floor(20 + next() * 2000) };
  });

  it("places every photo once, in order, inside the box, without overlaps", () => {
    for (const { sections, width } of cases) {
      const { rows, rowOf, height } = layoutRows(sections, width, options);
      const total = sections.reduce((n, s) => n + s.ratios.length, 0);
      expect(rowOf).toHaveLength(total);
      let pos = 0;
      let below = 0;
      rows.forEach((row, r) => {
        expect(row.top).toBeGreaterThanOrEqual(below);
        below = row.top + row.height;
        if (!isTiles(row)) return;
        expect(row.from).toBe(pos);
        expect(row.to).toBeGreaterThan(row.from);
        let edge = 0;
        row.left.forEach((l, k) => {
          expect(rowOf[row.from + k]).toBe(r);
          expect(l).toBeGreaterThanOrEqual(edge);
          expect(row.width[k]).toBeGreaterThan(0);
          edge = l + row.width[k];
        });
        expect(edge).toBeLessThanOrEqual(width);
        pos = row.to;
      });
      expect(pos).toBe(total);
      expect(height).toBe(below);
    }
  });

  it("changes a photo's width by a quarter at most", () => {
    for (const { sections, width } of cases) {
      const { rows } = layoutRows(sections, width, options);
      const ratios = sections.flatMap((s) => s.ratios);
      for (const row of rows.filter(isTiles)) {
        row.width.forEach((w, k) => {
          const natural = Math.min(width, Math.min(4, Math.max(0.4, ratios[row.from + k])) * 100);
          expect(w).toBeLessThanOrEqual(natural * STRETCH_MAX + 1);
          expect(w).toBeGreaterThanOrEqual(natural / STRETCH_MAX - 1);
        });
      }
    }
  });

  it("moves down to a later row and up to an earlier one, never out", () => {
    for (const { sections, width } of cases) {
      const layout = layoutRows(sections, width, options);
      layout.rowOf.forEach((row, pos) => {
        for (const steps of [1, 3, -1, -3]) {
          const to = moveByRows(layout, pos, steps);
          expect(layout.rowOf[to]).toBeDefined();
          if (to !== pos) expect(Math.sign(layout.rowOf[to] - row)).toBe(Math.sign(steps));
        }
      });
    }
  });
});

describe("moveByRows", () => {
  const layout = layoutRows([{ ratios: [1, 1, 1, 1, 1] }, { ratios: [3, 1] }], 320, options);

  it("goes to the photo nearest across, over headings", () => {
    expect(layout.rows.filter(isTiles).map((r) => [r.from, r.to])).toEqual([[0, 3], [3, 5], [5, 6], [6, 7]]);
    expect(moveByRows(layout, 2, 1)).toBe(4);
    expect(moveByRows(layout, 3, 1)).toBe(5);
    expect(moveByRows(layout, 5, -1)).toBe(4);
    expect(moveByRows(layout, 0, 99)).toBe(6);
  });

  it("stays at the ends and for a position that isn't there", () => {
    expect(moveByRows(layout, 1, -1)).toBe(1);
    expect(moveByRows(layout, 6, 1)).toBe(6);
    expect(moveByRows(layout, 42, 1)).toBe(42);
    expect(centreOf(layout, 42)).toBe(0);
  });
});

describe("rowAtY", () => {
  it("finds the row at a height, clamped to the ends", () => {
    const { rows } = lay(Array(30).fill(1.5), 480);
    expect(rowAtY(rows, -50)).toBe(0);
    expect(rowAtY(rows, 99)).toBe(0);
    expect(rowAtY(rows, 100)).toBe(1); // in the gap: the row below
    expect(rowAtY(rows, 107)).toBe(1);
    expect(rowAtY(rows, 1e9)).toBe(rows.length - 1);
    expect(rowAtY([], 10)).toBe(0);
  });
});

it("rowHeightFor: grows with the window, within limits", () => {
  expect([600, 900, 1920, 5000].map(rowHeightFor)).toEqual([128, 128, 200, 260]);
  expect(rowHeightFor(1410)).toBe(164);
});

describe("startOf", () => {
  const twenty = Array.from({ length: 20 }, () => 1);
  const layout = layoutRows([{ ratios: twenty }, { ratios: twenty }, { ratios: twenty }], 420, options);

  it("starts at an edge, with the row in sight", () => {
    for (const height of [100, 137, 300, 650]) {
      layout.rows.forEach((r, i) => {
        if (!isTiles(r)) return;
        const y = startOf(layout, i, height);
        expect(layout.rows.some((row) => row.top === y)).toBe(true);
        expect(r.top).toBeGreaterThanOrEqual(y);
        // A heading above it may take the room of a very low view.
        if (height > 137) expect(r.top + r.height).toBeLessThanOrEqual(y + height);
      });
    }
  });

  it("goes to the heading for the first row of a section", () => {
    const at = layout.rowOf[20];
    expect(startOf(layout, at, 650)).toBe(layout.rows[at - 1].top);
  });
});
