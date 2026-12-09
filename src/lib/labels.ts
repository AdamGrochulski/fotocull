import type { Category, CategoryKind, Clock, LabelOverrides } from "./event";
import type { MediaMeta } from "../types/photo";

/** Categories every event had before kinds of event (1.5.1), and still has
 * until one is picked. Fixed ids, so every computer's labels meet. */
export const BUILTIN_IDS = ["partners", "group", "breaks"] as const;
export type BuiltinId = (typeof BUILTIN_IDS)[number];

/** Categories the clock assigns: a lecture during its slot, breaks between.
 * Setting or taking off any of them by hand turns the automatic one off for
 * that photo. */
export const SLOT_KINDS: ReadonlySet<CategoryKind> = new Set<CategoryKind>(["lecture", "breaks"]);

/** Keys Shift+1..9 go to the first nine categories in the list. */
export const KEYED = 9;

export interface OrderedCategory extends Category {
  id: string;
  /** 1-9 for the first nine. */
  key?: number;
}

/** The categories with the built-in ones added where not stored yet (named in
 * the current language until first saved). Once an event type is picked,
 * only the stored ones: its categories were saved then, and any can go. */
export function withBuiltins(
  stored: Record<string, Category>,
  names: Record<BuiltinId, string>,
  template?: string,
): Record<string, Category> {
  if (template) return stored;
  const defaults: Record<BuiltinId, Category> = {
    partners: { kind: "partners", name: names.partners, order: 0 },
    group: { kind: "group", name: names.group, order: 1 },
    breaks: { kind: "breaks", name: names.breaks, order: 1000 },
  };
  return { ...defaults, ...stored };
}

/** Built-in categories not stored yet, to save before the first label. */
export function missingBuiltins(
  stored: Record<string, Category>,
  names: Record<BuiltinId, string>,
  template?: string,
): Record<string, Category> {
  if (template) return {};
  const all = withBuiltins(stored, names);
  return Object.fromEntries(BUILTIN_IDS.filter((id) => !stored[id]).map((id) => [id, all[id]]));
}

/** The list as shown, with keys for the first nine. */
export function orderCategories(cats: Record<string, Category>): OrderedCategory[] {
  return Object.entries(cats)
    .map(([id, c]) => ({ ...c, id }))
    .sort((a, b) => a.order - b.order || (a.start ?? "").localeCompare(b.start ?? "") || a.name.localeCompare(b.name))
    .map((c, i) => (i < KEYED ? { ...c, key: i + 1 } : c));
}

/** Orders 0..n-1 for a list in its new order: the categories whose order changed. */
export function renumber(list: OrderedCategory[]): Record<string, Category> {
  const out: Record<string, Category> = {};
  list.forEach((c, i) => {
    if (c.order !== i) out[c.id] = strip({ ...c, order: i });
  });
  return out;
}

/** A category as stored (without the list's id and key). */
export function strip(c: OrderedCategory): Category {
  const { id: _id, key: _key, ...rest } = c;
  return rest;
}

/** A new id for a category: random, so renaming never loses its labels. */
export function newCategoryId(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rand}`;
}

/** Where a new category goes: an own one after the other own ones (before the
 * lectures), a lecture among the lectures by its day and start, breaks last. */
export function insertAt(list: OrderedCategory[], c: Category): number {
  const when = (x: Category) => `${x.date ?? ""}${x.start ?? ""}`;
  const rank = (x: Category) => (x.kind === "breaks" ? 3 : x.kind === "lecture" ? 2 : 1);
  const after = (x: OrderedCategory) =>
    rank(x) > rank(c) ||
    (rank(x) === rank(c) && c.kind === "lecture" && when(x) > when(c));
  const i = list.findIndex(after);
  return i < 0 ? list.length : i;
}

/** Add categories to the list where they belong: the stored values to write
 * (the new ones and those that moved). */
export function addCategories(
  list: OrderedCategory[],
  added: { id: string; category: Category }[],
): Record<string, Category> {
  const next = [...list];
  for (const { id, category } of added) {
    next.splice(insertAt(next, category), 0, { ...category, id, order: -1 });
  }
  return renumber(next);
}

/** Which camera took a photo: the body's serial number when the EXIF has it,
 * else its model. Each gets its own clock offset. */
export function cameraKey(meta?: MediaMeta | null): string {
  const model = meta?.model?.trim() || "?";
  const serial = meta?.serial?.trim();
  return serial ? `${model}#${serial}` : model;
}

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?$/;

/** A local time (`YYYY-MM-DD[THH:MM[:SS[.fff]]]`) as milliseconds, counted
 * as if it were UTC: no time zone or daylight saving gets in the way. */
export function parseLocal(s: string | null | undefined): number | undefined {
  const m = s ? LOCAL.exec(s) : null;
  if (!m) return undefined;
  const [, y, mo, d, h = "0", mi = "0", sec = "0", frac = ""] = m;
  const ms = frac ? Math.round(Number(`0.${frac}`) * 1000) : 0;
  return Date.UTC(+y, +mo - 1, +d, +h, +mi, +sec, ms);
}

/** Milliseconds back to `YYYY-MM-DD` and `HH:MM:SS`. */
export function formatLocal(ms: number): { date: string; time: string } {
  const iso = new Date(ms).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 19) };
}

/** When a photo was really taken: its EXIF time plus its camera's offset. */
export function correctedMs(meta: MediaMeta | null | undefined, clocks: Record<string, Clock>): number | undefined {
  const t = parseLocal(meta?.capturedAt);
  if (t === undefined) return undefined;
  return t + (clocks[cameraKey(meta)]?.offsetSec ?? 0) * 1000;
}

export interface Slot {
  id: string;
  startMs: number;
  endMs: number;
  /** Midnight of the slot's day. */
  dayMs: number;
}

/** The lectures' times: on their own day in an agenda of several days, else
 * on the event day. A slot that ends before it starts runs past midnight. */
export function lectureSlots(cats: Record<string, Category>, date: string | undefined): Slot[] {
  if (!date) return [];
  const slots: Slot[] = [];
  for (const [id, c] of Object.entries(cats)) {
    if (c.kind !== "lecture" || !c.start || !c.end) continue;
    const day = c.date ?? date;
    const dayMs = parseLocal(day);
    const startMs = parseLocal(`${day}T${c.start}`);
    let endMs = parseLocal(`${day}T${c.end}`);
    if (startMs === undefined || endMs === undefined || dayMs === undefined) continue;
    if (endMs <= startMs) endMs += 24 * 3600 * 1000;
    slots.push({ id, startMs, endMs, dayMs });
  }
  return slots;
}

const DAY_MS = 24 * 3600 * 1000;

/** The category the clock gives a photo taken at `ms`: the lecture whose slot
 * holds it (of overlapping ones, the one that started last), else breaks on
 * the event's days. Nothing without lectures, on other days, or without a time. */
export function autoCategory(ms: number | undefined, slots: Slot[], date: string | undefined): string | undefined {
  if (ms === undefined || slots.length === 0) return undefined;
  let best: Slot | undefined;
  for (const s of slots) {
    if (s.startMs <= ms && ms < s.endMs && (!best || s.startMs > best.startMs)) best = s;
  }
  if (best) return best.id;
  const days = slots.map((s) => s.dayMs);
  const day = parseLocal(date);
  if (day !== undefined) days.push(day);
  return days.some((d) => ms >= d && ms < d + DAY_MS) ? "breaks" : undefined;
}

export interface Label {
  id: string;
  /** Given by the clock, not by hand. */
  auto: boolean;
}

/** Whether a photo's lecture or break was set (or taken off) by hand. */
export function slotTouched(manual: LabelOverrides | undefined, cats: Record<string, Category>): boolean {
  return !!manual && Object.keys(manual).some((id) => {
    const kind = cats[id]?.kind;
    return kind !== undefined && SLOT_KINDS.has(kind);
  });
}

/** A photo's labels: those added by hand, and the automatic one unless a
 * lecture or break was touched by hand. In list order. */
export function effectiveLabels(
  manual: LabelOverrides | undefined,
  auto: string | undefined,
  cats: Record<string, Category>,
): Label[] {
  const out: Label[] = [];
  if (auto && cats[auto] && !slotTouched(manual, cats)) out.push({ id: auto, auto: true });
  for (const [id, on] of Object.entries(manual ?? {})) {
    if (on && cats[id] && !out.some((l) => l.id === id)) out.push({ id, auto: false });
  }
  return out.sort((a, b) => cats[a.id].order - cats[b.id].order);
}

/** The change that turns category `id` on or off for a photo. Off by hand is
 * remembered for a lecture or break (so the clock doesn't put it back) and
 * for the group (so the face count doesn't suggest it again); other
 * categories simply drop their entry. */
export function togglePatch(on: boolean, id: string, cats: Record<string, Category>): Record<string, boolean | null> {
  if (on) return { [id]: true };
  const kind = cats[id]?.kind;
  return { [id]: kind && (SLOT_KINDS.has(kind) || kind === "group") ? false : null };
}

/** The change that gives a photo's lecture or break back to the clock. */
export function resetAutoPatch(
  manual: LabelOverrides | undefined,
  cats: Record<string, Category>,
): Record<string, null> {
  const out: Record<string, null> = {};
  for (const id of Object.keys(manual ?? {})) {
    const kind = cats[id]?.kind;
    if (!kind || SLOT_KINDS.has(kind)) out[id] = null;
  }
  return out;
}

/** Overrides with a patch applied (`null` drops an entry). */
export function applyPatch(
  manual: LabelOverrides | undefined,
  patch: Record<string, boolean | null>,
): LabelOverrides | undefined {
  const next = { ...manual };
  for (const [id, v] of Object.entries(patch)) {
    if (v === null) delete next[id];
    else next[id] = v;
  }
  return Object.keys(next).length ? next : undefined;
}

/** Two letters for a category with no key (`Jan Kowalski` → `JK`). */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}
