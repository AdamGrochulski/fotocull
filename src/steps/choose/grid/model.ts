import type { Label } from "../../../lib/labels";
import type { CopyStatus, EarlierStatus } from "../../../state/appStore";
import type { Decision } from "../../../types/review";

/** What the grid shows, worked out from the store: no React here. */

/** "all" leaves out photos copied or rejected before, except that copied ones
 * stay in when a category is picked, so their categories can be changed. The
 * last three show only those photos. */
export type Filter = "all" | "undecided" | "kept" | "rejected" | EarlierFilter;
export type EarlierFilter = "copied" | "rejectedEarlier" | "noRaw";

export const EARLIER_FILTERS: readonly EarlierFilter[] = ["copied", "rejectedEarlier", "noRaw"];

/** Photos of one category, without any, all ("any"), or suggested for the
 * group by their faces. */
export type CategoryFilter = "any" | "none" | "suggested" | { id: string };

/** Copied now wins over an earlier status (a RAW just added), which wins over
 * being copied. */
export type Status = CopyStatus | EarlierStatus;

/** One tile: a photo, or a burst folded into one. */
export interface Item {
  /** The photo on the tile: the first of `frames`. */
  index: number;
  /** The photos it stands for, all of them shown by the filter. */
  frames: number[];
  /** Its place in a burst with more than one frame shown. */
  burst?: { size: number; nth: number; first: number };
}

export type Decisions = readonly (Decision | undefined)[];
export type Statuses = readonly (Status | undefined)[];

export function statusOf(copy: CopyStatus | undefined, earlier: EarlierStatus | undefined): Status | undefined {
  return copy === "copied" ? copy : (earlier ?? copy);
}

/** Whether the destination has a copy of it. */
export function inArchive(status: Status | undefined): boolean {
  return status === "copied" || status === "noRaw";
}

/** Whether a filter shows a photo. `copiedToo`: "all" has the copied ones. */
export function passes(d: Decision | undefined, status: Status | undefined, filter: Filter, copiedToo: boolean): boolean {
  if (filter === "copied") return status === "copied";
  if (filter === "rejectedEarlier") return status === "rejected";
  if (filter === "noRaw") return status === "noRaw";
  if (inArchive(status)) return filter === "all" && copiedToo;
  if (status === "rejected") return false;
  if (filter === "all") return true;
  if (filter === "undecided") return !d;
  return d?.kind === (filter === "kept" ? "accept" : "reject");
}

export function inCategory(labels: readonly Label[] | undefined, suggested: boolean, category: CategoryFilter): boolean {
  if (category === "any") return true;
  if (category === "none") return !labels?.length;
  if (category === "suggested") return suggested;
  return !!labels?.some((l) => l.id === category.id);
}

/** The tiles, in the order of the bursts. A burst with several frames shown
 * is one tile when `stack` is on and its first frame isn't in `unfolded`. */
export function buildItems(
  bursts: readonly number[][],
  shows: (i: number) => boolean,
  stack: boolean,
  unfolded: ReadonlySet<number>,
): Item[] {
  const items: Item[] = [];
  for (const g of bursts) {
    const frames = g.filter(shows);
    if (frames.length === 0) continue;
    const burst = (nth: number) => (frames.length > 1 ? { size: frames.length, nth, first: g[0] } : undefined);
    if (stack && frames.length > 1 && !unfolded.has(g[0])) {
      items.push({ index: frames[0], frames, burst: burst(1) });
    } else {
      frames.forEach((i, k) => items.push({ index: i, frames: [i], burst: burst(k + 1) }));
    }
  }
  return items;
}

/** The tile of every photo shown, by position. */
export function positions(items: readonly Item[]): Map<number, number> {
  const at = new Map<number, number>();
  items.forEach((it, pos) => it.frames.forEach((i) => at.set(i, pos)));
  return at;
}

/** The tile for a photo, or if it isn't shown the next one after it in
 * shooting order (the last one at the end); -1 when there is none at all. */
export function tileFor(items: readonly Item[], at: ReadonlyMap<number, number>, photo: number): number {
  const here = at.get(photo);
  if (here !== undefined) return here;
  let after = -1;
  let last = -1;
  items.forEach((it, pos) => {
    if (it.index > photo && (after < 0 || it.index < items[after].index)) after = pos;
    if (last < 0 || it.index > items[last].index) last = pos;
  });
  return after >= 0 ? after : last;
}

/** How many of a tile's frames are kept and rejected; the rest is open. Of a
 * photo copied without its RAW the question is the RAW: kept once queued. */
export interface Share {
  keep: number;
  reject: number;
  of: number;
}

export function shareOf(frames: readonly number[], decisions: Decisions, statuses: Statuses): Share {
  const share = { keep: 0, reject: 0, of: frames.length };
  for (const i of frames) {
    const status = statuses[i];
    if (status === "copied" || status === "copying") share.keep++;
    else if (status === "rejected" || decisions[i]?.kind === "reject") share.reject++;
    else if (decisions[i]) share.keep++;
  }
  return share;
}

/** What can be done with these photos. */
export interface Abilities {
  /** Not decided for good: they take a decision, a name and the RAW choice. */
  open: number[];
  /** Rejected before: can come back. */
  restorable: number[];
  /** Copied without the RAW that is on the card. */
  noRaw: number[];
}

export function abilitiesOf(photos: readonly number[], statuses: Statuses): Abilities {
  const out: Abilities = { open: [], restorable: [], noRaw: [] };
  for (const i of photos) {
    if (statuses[i] === undefined) out.open.push(i);
    else if (statuses[i] === "rejected") out.restorable.push(i);
    else if (statuses[i] === "noRaw") out.noRaw.push(i);
  }
  return out;
}

/** The categories of all frames of a tile: by time only if every frame that
 * has it got it by time. */
export function labelsOf(frames: readonly number[], photoLabels: readonly Label[][]): Label[] {
  const out = new Map<string, Label>();
  for (const i of frames) {
    for (const l of photoLabels[i] ?? []) {
      const have = out.get(l.id);
      out.set(l.id, { id: l.id, auto: have ? have.auto && l.auto : l.auto });
    }
  }
  return [...out.values()];
}
