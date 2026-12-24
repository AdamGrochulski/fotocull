import { blockLabel, timeBlocks, timeRange } from "../../../lib/blocks";
import type { Label, OrderedCategory, Slot } from "../../../lib/labels";
import type { Item } from "./model";

/** A part of the shoot: a lecture, what was between two, or photos taken
 * without a longer pause. */
export interface Part {
  key: string;
  /** The lecture's or the breaks' name; parts by time have none. */
  name?: string;
  /** The lecture's category, which its photos needn't show again. */
  category?: string;
  startMs?: number;
  endMs?: number;
}

/** Every photo's part, in the order they are shown. Made from all photos, so
 * a filter hides parts but never moves their borders. */
export interface Parts {
  of: number[];
  parts: Part[];
}

export interface GridSection {
  key: string;
  /** Without one the photos have no heading. */
  part?: Part;
  items: Item[];
  /** All photos of its tiles. */
  photos: number[];
}

export function partsByTime(times: readonly (number | undefined)[], gapMin: number): Parts {
  const { of, blocks } = timeBlocks(times, gapMin);
  return { of, parts: blocks.map((b) => ({ key: `t${b.first}`, startMs: b.startMs, endMs: b.endMs })) };
}

/** By lecture: photos go to the one they are in, by time or by hand; the rest
 * to the pause it was taken in, before the first lecture, between two or
 * after the last. */
export function partsByLecture(
  times: readonly (number | undefined)[],
  labels: readonly (readonly Label[])[],
  categories: readonly OrderedCategory[],
  slots: readonly Slot[],
): Parts {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const sorted = [...slots].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  // Even places are the pauses, odd ones the lectures between them.
  const place = new Map(sorted.map((s, k) => [s.id, 2 * k + 1]));
  const untimed = 2 * sorted.length + 1;
  const NO_TIME = untimed + categories.length;

  const found = new Map<number, Part & { allBreaks?: string }>();
  const places = times.map((ms, i) => {
    const mine = labels[i] ?? [];
    const lecture = mine.find((l) => byId.get(l.id)?.kind === "lecture");
    if (lecture) {
      const c = byId.get(lecture.id)!;
      const at = place.get(c.id) ?? untimed + categories.indexOf(c);
      const slot = sorted[(at - 1) / 2];
      if (!found.has(at)) {
        const when = place.has(c.id) ? { startMs: slot.startMs, endMs: slot.endMs } : {};
        found.set(at, { key: `l${c.id}`, name: c.name, category: c.id, ...when });
      }
      return at;
    }
    const at = ms === undefined ? NO_TIME : 2 * sorted.filter((s) => s.startMs <= ms).length;
    const breaks = mine.map((l) => byId.get(l.id)).find((c) => c?.kind === "breaks")?.name;
    const part = found.get(at);
    if (!part) found.set(at, { key: `p${at}`, allBreaks: breaks, startMs: ms, endMs: ms });
    else {
      if (part.allBreaks !== breaks) part.allBreaks = undefined;
      if (ms !== undefined) {
        part.startMs = Math.min(part.startMs ?? ms, ms);
        part.endMs = Math.max(part.endMs ?? ms, ms);
      }
    }
    return at;
  });

  const order = [...found.keys()].sort((a, b) => a - b);
  const rank = new Map(order.map((at, k) => [at, k]));
  return {
    of: places.map((at) => rank.get(at)!),
    parts: order.map((at) => {
      const { allBreaks, ...part } = found.get(at)!;
      return allBreaks ? { ...part, name: allBreaks } : part;
    }),
  };
}

/** The tiles under their headings; a burst goes with its first frame. Without
 * parts, all in one section with no heading. */
export function sectionsOf(items: Item[], parts: Parts | null): GridSection[] {
  if (!parts) return [{ key: "all", items, photos: items.flatMap((it) => it.frames) }];
  const out = parts.parts.map((part): GridSection => ({ key: part.key, part, items: [], photos: [] }));
  for (const it of items) {
    const s = out[parts.of[it.index]];
    if (!s) continue;
    s.items.push(it);
    s.photos.push(...it.frames);
  }
  return out.filter((s) => s.items.length > 0);
}

/** What the heading says: a name and when, or only when. The day is there
 * where the time alone would not do. */
export function headingOf(part: Part, days: number, lang: string): { name?: string; time?: string } {
  const full = blockLabel(part, lang);
  if (!part.name) return { name: full };
  return { name: part.name, time: days > 1 ? full : timeRange(part) };
}

/** How many days the parts are spread over. */
export function daysOf(parts: readonly Part[]): number {
  const days = new Set<number>();
  for (const p of parts) if (p.startMs !== undefined) days.add(Math.floor(p.startMs / 86_400_000));
  return days.size;
}
