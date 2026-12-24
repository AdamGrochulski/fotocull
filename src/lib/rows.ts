/** Rows of photos in their own proportions, all of one height, filled to both
 * edges: where every tile goes. Pure numbers, drawn by `ui/PhotoRows`. */

export interface RowsOptions {
  /** Height of the pictures, which the proportions are for. */
  rowHeight: number;
  /** Room under each picture, inside its tile. */
  foot?: number;
  /** Between tiles and between rows. */
  gap: number;
  /** Room for a section's heading, the gap under it included. */
  headHeight: number;
  /** Room above a heading that isn't the first. */
  sectionGap?: number;
}

/** One section: the proportions (width / height) of its photos in order. */
export interface RowsSection {
  ratios: readonly number[];
  /** No heading above it. */
  bare?: boolean;
}

/** A section's heading, or the tiles at positions [from, to), counted through
 * all sections, with their left edges and widths. */
export type Row =
  | { top: number; height: number; section: number }
  | { top: number; height: number; from: number; to: number; left: number[]; width: number[] };

export type TileRow = Extract<Row, { from: number }>;

export interface RowsLayout {
  rows: Row[];
  /** Row of each position. */
  rowOf: number[];
  height: number;
}

/** Used for a photo whose proportions aren't known or make no sense. */
export const DEFAULT_RATIO = 1.5;
/** Panoramas and slivers are cropped to these, so one can't fill a screen. */
const RATIO_MIN = 0.4;
const RATIO_MAX = 4;
/** A row is stretched at most this much to reach the edge; with less in it, it
 * ends early. The picture is cropped by as much, so its shape stays true. */
export const STRETCH_MAX = 1.25;

export const isTiles = (row: Row): row is TileRow => "from" in row;

function cleanRatio(r: number): number {
  return Number.isFinite(r) && r > 0 ? Math.min(RATIO_MAX, Math.max(RATIO_MIN, r)) : DEFAULT_RATIO;
}

/** Lay out the sections in a box `width` wide. Empty sections are left out. */
export function layoutRows(sections: readonly RowsSection[], width: number, options: RowsOptions): RowsLayout {
  const { rowHeight, gap, headHeight, sectionGap = 0, foot = 0 } = options;
  const rows: Row[] = [];
  const rowOf: number[] = [];
  if (!(width > 0)) return { rows, rowOf, height: 0 };
  let top = 0;
  let base = 0;
  sections.forEach(({ ratios, bare }, section) => {
    if (ratios.length === 0) return;
    if (rows.length > 0) top += sectionGap;
    if (!bare) {
      rows.push({ top, height: headHeight, section });
      top += headHeight;
    }
    const natural = ratios.map((r) => Math.min(width, cleanRatio(r) * rowHeight));
    let from = 0;
    while (from < natural.length) {
      const { to, stretch } = fillRow(natural, from, width, gap);
      const left: number[] = [];
      const widths: number[] = [];
      let x = 0;
      for (let i = from; i < to; i++) {
        // Edges are rounded, not widths: the row ends where it should.
        const l = Math.round(x);
        x += natural[i] * stretch;
        left.push(l);
        widths.push(Math.max(1, Math.round(x) - l));
        x += gap;
        rowOf.push(rows.length);
      }
      rows.push({ top, height: rowHeight + foot, from: base + from, to: base + to, left, width: widths });
      top += rowHeight + foot + gap;
      from = to;
    }
    base += ratios.length;
  });
  return { rows, rowOf, height: rows.length > 0 && isTiles(rows[rows.length - 1]) ? top - gap : top };
}

/** The tiles from `from` that share a row, and how much to stretch them. One
 * too many is squeezed in when that is the smaller change. */
function fillRow(natural: number[], from: number, width: number, gap: number): { to: number; stretch: number } {
  let to = from;
  let sum = 0;
  while (to < natural.length && sum + natural[to] + gap * (to - from) <= width) sum += natural[to++];
  // The last row of a section keeps its size.
  if (to === natural.length) return { to, stretch: 1 };
  const grow = (width - gap * (to - from - 1)) / sum;
  const shrink = (width - gap * (to - from)) / (sum + natural[to]);
  if (shrink > 1 / STRETCH_MAX && 1 / shrink < grow) return { to: to + 1, stretch: shrink };
  return { to, stretch: Math.min(grow, STRETCH_MAX) };
}

/** Height of the pictures for a window this wide: 128 px in the smallest one,
 * 200 px at 1920. */
export function rowHeightFor(windowWidth: number): number {
  const h = 128 + ((windowWidth - 900) * 72) / 1020;
  return Math.round(Math.min(260, Math.max(128, h)));
}

/** Where to start a view `height` high so that this row is near its middle and
 * the first one isn't cut: at a row's edge, or at the heading of a section
 * that begins with it. */
export function startOf({ rows }: RowsLayout, row: number, height: number): number {
  const headed = (i: number) => (i > 0 && isTiles(rows[i]) && !isTiles(rows[i - 1]) ? i - 1 : i);
  if (headed(row) !== row) return rows[row - 1].top;
  const { top, height: own } = rows[row];
  const middle = top - (height - own) / 2;
  if (middle <= 0) return 0;
  let first = rowAtY(rows, middle);
  // Starting higher must not push the row itself out at the foot.
  const fits = (i: number) => top + own - rows[i].top <= height;
  if (fits(headed(first))) return rows[headed(first)].top;
  while (first < row && !fits(first)) first++;
  return rows[first].top;
}

/** The first row that ends below `y`; the last one past the end. */
export function rowAtY(rows: readonly Row[], y: number): number {
  let lo = 0;
  let hi = rows.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].top + rows[mid].height <= y) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(0, lo);
}

/** The middle of a tile, across. */
export function centreOf(layout: RowsLayout, pos: number): number {
  const row = layout.rows[layout.rowOf[pos]] as TileRow | undefined;
  return row ? row.left[pos - row.from] + row.width[pos - row.from] / 2 : 0;
}

/** The position `steps` rows down (up when negative), nearest to `x` across. */
export function moveByRows(layout: RowsLayout, pos: number, steps: number, x = centreOf(layout, pos)): number {
  const { rows, rowOf } = layout;
  if (rowOf[pos] === undefined) return pos;
  let target = rowOf[pos];
  const dir = Math.sign(steps);
  for (let left = Math.abs(steps), i = target + dir; left > 0 && i >= 0 && i < rows.length; i += dir) {
    if (!isTiles(rows[i])) continue;
    target = i;
    left--;
  }
  if (target === rowOf[pos]) return pos;
  const row = rows[target] as TileRow;
  let best = 0;
  let distance = Infinity;
  row.left.forEach((l, k) => {
    const d = Math.abs(l + row.width[k] / 2 - x);
    if (d < distance) {
      best = k;
      distance = d;
    }
  });
  return row.from + best;
}
