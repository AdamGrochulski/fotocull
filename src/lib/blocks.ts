/** Parts of a shoot, split where nobody took a photo for a while: the talks
 * of a day, the stops of a trip, the evenings of a party. Nothing is stored;
 * the grid draws a header above each. */

export interface Block {
  /** Photo indices, first and last (inclusive), in shooting order. */
  first: number;
  last: number;
  /** Earliest and latest time taken (ms, local), if any photo has one. */
  startMs?: number;
  endMs?: number;
}

/** Blocks of photos in list order, given each one's time taken. A photo
 * without a time stays in the block it's in, and a time earlier than the
 * block's latest (another camera, a clock off) never splits. */
export function timeBlocks(times: readonly (number | undefined)[], gapMin: number): { of: number[]; blocks: Block[] } {
  const of: number[] = [];
  const blocks: Block[] = [];
  const gap = gapMin * 60_000;
  let cur: Block | undefined;
  times.forEach((t, i) => {
    if (!cur || (t !== undefined && cur.endMs !== undefined && t - cur.endMs >= gap)) {
      cur = { first: i, last: i };
      blocks.push(cur);
    }
    cur.last = i;
    if (t !== undefined) {
      cur.startMs = cur.startMs === undefined ? t : Math.min(cur.startMs, t);
      cur.endMs = cur.endMs === undefined ? t : Math.max(cur.endMs, t);
    }
    of.push(blocks.length - 1);
  });
  return { of, blocks };
}

/** A row of the grid: a block's header, or tiles at positions [from, to). */
export type GridRow = { top: number; head: number } | { top: number; from: number; to: number };

export interface GridLayout {
  rows: GridRow[];
  /** Row of each tile position. */
  rowOf: number[];
  height: number;
}

/** Rows for `n` tiles, `cols` to a row, each block starting on a row of its
 * own under its header. `blockAt(pos)` is undefined when there are none. */
export function layoutGrid(
  n: number,
  cols: number,
  rowH: number,
  headH: number,
  blockAt: (pos: number) => number | undefined,
): GridLayout {
  const rows: GridRow[] = [];
  const rowOf: number[] = [];
  let top = 0;
  let pos = 0;
  while (pos < n) {
    const block = blockAt(pos);
    if (block !== undefined) {
      rows.push({ top, head: block });
      top += headH;
    }
    let end = pos;
    while (end < n && blockAt(end) === block) end++;
    for (let from = pos; from < end; from += cols) {
      const to = Math.min(end, from + cols);
      for (let p = from; p < to; p++) rowOf[p] = rows.length;
      rows.push({ top, from, to });
      top += rowH;
    }
    pos = end;
  }
  return { rows, rowOf, height: top };
}

/** The first row whose bottom is below `y` (rows are in order). */
export function rowAt(rows: readonly GridRow[], y: number, rowH: number, headH: number): number {
  let lo = 0;
  let hi = rows.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const r = rows[mid];
    if (r.top + ("head" in r ? headH : rowH) <= y) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(0, lo);
}

/** The tile position `steps` tile rows away from `pos`, in the same column
 * as far as that row reaches. */
export function moveRows(layout: GridLayout, pos: number, steps: number): number {
  const { rows, rowOf } = layout;
  const r = rowOf[pos];
  if (r === undefined) return pos;
  const here = rows[r] as { from: number };
  const col = pos - here.from;
  let target = r;
  let left = Math.abs(steps);
  const dir = Math.sign(steps);
  for (let i = r + dir; i >= 0 && i < rows.length && left > 0; i += dir) {
    if ("head" in rows[i]) continue;
    target = i;
    left--;
  }
  const row = rows[target] as { from: number; to: number };
  return Math.min(row.from + col, row.to - 1);
}

/** "Sat 5 Dec, 10:02-11:40", or with both days when a block runs past
 * midnight. Times are local, kept as UTC (see `parseLocal`). */
export function blockLabel(block: Block, lang: string): string | undefined {
  if (block.startMs === undefined || block.endMs === undefined) return undefined;
  const day = new Intl.DateTimeFormat(lang, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const time = (ms: number) => new Date(ms).toISOString().slice(11, 16);
  const sameDay = Math.floor(block.startMs / 86_400_000) === Math.floor(block.endMs / 86_400_000);
  return sameDay
    ? `${day.format(block.startMs)}, ${time(block.startMs)}-${time(block.endMs)}`
    : `${day.format(block.startMs)} ${time(block.startMs)} - ${day.format(block.endMs)} ${time(block.endMs)}`;
}
