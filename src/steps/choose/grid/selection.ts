import type { Item } from "./model";

/** The photos marked by hand. Empty most of the time: the keys then act on
 * the current photo. */
export type Marked = ReadonlySet<number>;

export const NONE: Marked = new Set();

/** The marked photos among those shown. A folded burst with one frame marked
 * counts whole: what is done to its tile is done to all of it. */
export function selectedOf(marked: Marked, items: readonly Item[]): number[] {
  if (marked.size === 0) return [];
  return items.flatMap((it) => (it.frames.some((i) => marked.has(i)) ? it.frames : [])).sort((a, b) => a - b);
}

/** Mark a tile or take the mark off. With nothing marked yet the current one
 * is marked too, as a click before it would have done in a file manager. */
export function toggled(marked: Marked, items: readonly Item[], current: number, pos: number): Marked {
  const next = new Set(selectedOf(marked, items));
  if (next.size === 0 && current !== pos) items[current]?.frames.forEach((i) => next.add(i));
  const frames = items[pos]?.frames ?? [];
  const on = !frames.some((i) => next.has(i));
  for (const i of frames) {
    if (on) next.add(i);
    else next.delete(i);
  }
  return next;
}

/** Every tile from one position to the other, whichever comes first. */
export function ranged(items: readonly Item[], from: number, to: number): Marked {
  return new Set(items.slice(Math.min(from, to), Math.max(from, to) + 1).flatMap((it) => it.frames));
}
