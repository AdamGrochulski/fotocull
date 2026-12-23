import type { EventInfo } from "../../lib/event";
import { timeBlocks, type Block } from "../../lib/blocks";
import { SLOT_KINDS, type Label, type OrderedCategory } from "../../lib/labels";
import { isStockCategory } from "../../lib/templates";
import type { EarlierStatus } from "../../state/decisions";
import type { CopyStatus } from "../../state/appStore";
import type { Decision } from "../../types/review";
import type { Photo } from "../../types/photo";
import type { Video } from "../../types/video";

/** What a copy holds. A photo copied earlier that now gets its RAW counts
 * under `raw` only. */
export interface CopyCount {
  photos: number;
  raw: number;
  clips: number;
}

/** What is on the card and what was decided about it. */
export interface Choices {
  photos: readonly Photo[];
  decisions: readonly (Decision | undefined)[];
  earlier: Readonly<Record<string, EarlierStatus>>;
  videos: readonly Video[];
  videoDecisions: readonly (Decision | undefined)[];
  copyState: Readonly<Record<string, CopyStatus>>;
}

/** Kept photos and clips in shooting order. */
export function keptIndices(c: Choices): { photos: number[]; clips: number[] } {
  const kept = (ds: Choices["decisions"], n: number) =>
    Array.from({ length: n }, (_, i) => i).filter((i) => ds[i]?.kind === "accept");
  return { photos: kept(c.decisions, c.photos.length), clips: kept(c.videoDecisions, c.videos.length) };
}

/** Kept items in this state of the copy (undefined: not copied yet). */
export function countKept(c: Choices, status: CopyStatus | undefined): CopyCount {
  const out: CopyCount = { photos: 0, raw: 0, clips: 0 };
  const kept = keptIndices(c);
  for (const i of kept.photos) {
    const p = c.photos[i];
    if (c.copyState[p.hash ?? ""] !== status) continue;
    if (c.earlier[p.hash ?? ""] === "noRaw") out.raw++;
    else {
      out.photos++;
      if (c.decisions[i]?.includeArw && p.jpgPath && p.arwPath) out.raw++;
    }
  }
  for (const i of kept.clips) if (c.copyState[c.videos[i].hash ?? ""] === status) out.clips++;
  return out;
}

export function isNothing(c: CopyCount): boolean {
  return c.photos + c.raw + c.clips === 0;
}

/** The switch for all RAW files: how many kept photos could have one copied
 * and how many will. */
export function rawTally(c: Choices): { able: number; on: number } {
  const open = keptIndices(c).photos.filter((i) => {
    const { hash = "", jpgPath, arwPath } = c.photos[i];
    return jpgPath && arwPath && !c.copyState[hash] && !c.earlier[hash];
  });
  return { able: open.length, on: open.filter((i) => c.decisions[i]?.includeArw).length };
}

/** The first photo, else clip, without a decision. */
export function firstUndecided(c: Choices): { media: "photos" | "videos"; index: number } | null {
  const photo = c.photos.findIndex((p, i) => !c.decisions[i] && !c.earlier[p.hash ?? ""]);
  if (photo >= 0) return { media: "photos", index: photo };
  const clip = c.videos.findIndex((_, i) => !c.videoDecisions[i]);
  return clip >= 0 ? { media: "videos", index: clip } : null;
}

/** Photos of one lecture (or of the breaks), or of one part of the day. */
export interface KeptGroup {
  key: string;
  category?: OrderedCategory;
  block?: Block;
  photos: number[];
}

/**
 * Kept photos by lecture, those outside any by time block, each group where
 * its first photo is. Blocks are worked out over the whole shoot, so they are
 * the grid's; `gapMin` 0 means no blocks.
 */
export function groupKept(
  kept: readonly number[],
  labels: readonly (readonly Label[])[],
  categories: readonly OrderedCategory[],
  times: readonly (number | undefined)[],
  gapMin: number,
): KeptGroup[] {
  const slots = new Map(categories.filter((c) => SLOT_KINDS.has(c.kind)).map((c) => [c.id, c]));
  const hasLectures = categories.some((c) => c.kind === "lecture");
  const blocks = gapMin > 0 ? timeBlocks(times, gapMin) : null;
  const groups = new Map<string, KeptGroup>();
  for (const i of kept) {
    const category = hasLectures ? labels[i]?.map((l) => slots.get(l.id)).find((c) => c) : undefined;
    const b = blocks?.of[i];
    const key = category ? `c-${category.id}` : `b-${b ?? 0}`;
    const group = groups.get(key);
    if (group) group.photos.push(i);
    else groups.set(key, { key, category, block: category || b === undefined ? undefined : blocks?.blocks[b], photos: [i] });
  }
  return [...groups.values()];
}

/** Whether anyone set up this destination's event: a kind or a day was
 * picked, there is an own category or a talk, or a photo has a label. */
export function hasEvent(
  info: EventInfo,
  categories: readonly OrderedCategory[],
  labels: Readonly<Record<string, Record<string, boolean>>>,
): boolean {
  return (
    !!info.template ||
    !!info.date ||
    categories.some((c) => !isStockCategory(c.id)) ||
    Object.values(labels).some((l) => Object.values(l).some(Boolean))
  );
}

/** The last two folders of a path: enough to know it by. */
export function shortPath(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  return parts.length > 0 ? parts.slice(-2).join(" / ") : path;
}
