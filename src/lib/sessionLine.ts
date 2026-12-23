/**
 * The line over the bottom bar: the whole session at a glance, one segment per
 * photo, or per few photos when there are more of them than pixels.
 */

/** What a segment says: no decision yet, kept, rejected. */
export type Mark = "open" | "keep" | "reject";

/** A part of the line, in whole pixels. */
export interface Segment {
  x: number;
  w: number;
  mark: Mark;
}

/** Segments at least this wide get a gap after them. */
const GAP_FROM = 4;

/** One mark for several photos: open while any of them waits, else kept if
 * any is. */
function markOf(marks: readonly Mark[], from: number, to: number): Mark {
  let kept = false;
  for (let i = from; i < to; i++) {
    if (marks[i] === "open") return "open";
    if (marks[i] === "keep") kept = true;
  }
  return kept ? "keep" : "reject";
}

/** The segments of a line `width` pixels long, left to right. Neighbours of
 * one mark are joined when there is no room for gaps. */
export function segments(marks: readonly Mark[], width: number): Segment[] {
  const px = Math.floor(width);
  if (!(px > 0) || marks.length === 0) return [];
  const n = Math.min(marks.length, px);
  const gap = px / n >= GAP_FROM ? 1 : 0;
  const out: Segment[] = [];
  for (let b = 0; b < n; b++) {
    const mark = markOf(marks, Math.floor((b * marks.length) / n), Math.floor(((b + 1) * marks.length) / n));
    const x = Math.floor((b * px) / n);
    const w = Math.floor(((b + 1) * px) / n) - x - gap;
    const last = out[out.length - 1];
    if (!gap && last?.mark === mark) last.w += w;
    else out.push({ x, w, mark });
  }
  return out;
}

/** The photo under `x` on a line `width` long; undefined without photos. */
export function photoAt(x: number, width: number, count: number): number | undefined {
  if (!(width > 0) || count <= 0 || Number.isNaN(x)) return undefined;
  return Math.max(0, Math.min(count - 1, Math.floor((x / width) * count)));
}

/** Where the current photo is marked, never narrower than `min`. */
export function markerAt(pos: number, count: number, width: number, min = 3): { x: number; w: number } {
  const w = Math.min(width, Math.max(min, Math.floor(width / count) - (width / count >= GAP_FROM ? 1 : 0)));
  const x = Math.floor((pos * width) / count);
  return { x: Math.max(0, Math.min(width - w, x)), w };
}
