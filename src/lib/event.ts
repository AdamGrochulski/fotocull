import { invoke } from "@tauri-apps/api/core";
import type { Adjust } from "./adjust";
import type { TemplateId } from "./templates";

/** What a category is for. Lectures come from the agenda; partners, group
 * photos and breaks are always there; custom ones are added by hand. */
export type CategoryKind = "lecture" | "partners" | "group" | "breaks" | "custom";

export interface Category {
  kind: CategoryKind;
  /** Shown in the app and used as the folder name. */
  name: string;
  /** Lectures: who gives it, what about, and when (`HH:MM`, local time). */
  speaker?: string;
  title?: string;
  start?: string;
  end?: string;
  /** Lectures of an agenda of several days: their day (`YYYY-MM-DD`). */
  date?: string;
  /** Position in the list; the first nine get Shift+1-9. */
  order: number;
  /** `{name}` in export file names, when not the default (`naming.ts`). */
  fileName?: string;
}

/** How far one camera's clock is off. */
export interface Clock {
  offsetSec: number;
  model?: string;
  serial?: string;
}

/** Labels given to one photo by hand, per category: true added, false taken
 * off (an automatic one too). Categories not listed follow the automatic
 * assignment. */
export type LabelOverrides = Record<string, boolean>;

/** The event's own values. */
export interface EventInfo {
  /** `YYYY-MM-DD`; lectures are matched on this day only. */
  date?: string;
  /** The kind of event picked (its categories were added then). Unset: an
   * event from before 1.5.1, with partners, group and breaks built in. */
  template?: TemplateId;
  /** Photos get lectures by time. Unset: as the kind of event has it
   * (`agendaOn`). */
  agenda?: boolean;
  /** Export settings, read through `exportSettings` (`naming.ts`). */
  exportPattern?: string;
  exportAscii?: boolean;
  exportWeb?: boolean;
  exportFull?: boolean;
}

/** Every computer's event data for one destination, merged (latest wins). */
export interface EventView {
  event: EventInfo;
  categories: Record<string, Category>;
  labels: Record<string, LabelOverrides>;
  clocks: Record<string, Clock>;
  /** JPG corrections per category id, and photos' own per hash. */
  adjust: Record<string, Adjust>;
  photoAdjust: Record<string, Adjust>;
}

/** Changes since the last save; `null` clears a value on every computer. */
export interface EventDelta {
  event?: { [K in keyof EventInfo]?: EventInfo[K] | null };
  categories?: Record<string, Category | null>;
  labels?: Record<string, Record<string, boolean | null>>;
  clocks?: Record<string, Clock | null>;
  adjust?: Record<string, Adjust | null>;
  photoAdjust?: Record<string, Adjust | null>;
}

/** Open a destination's event (`.fotocull/event-*.json`). */
export async function eventOpen(destDir: string): Promise<EventView> {
  return invoke<EventView>("event_open", { destDir });
}

/** Save changes to this computer's event file in the destination. */
export async function eventPut(destDir: string, delta: EventDelta): Promise<void> {
  await invoke("event_put", { destDir, delta });
}

/** What changed from `saved` to `now`, per photo and category: the new state
 * or `null` (back to automatic). */
export function diffLabels(
  saved: Record<string, LabelOverrides>,
  now: Record<string, LabelOverrides>,
): Record<string, Record<string, boolean | null>> {
  const out: Record<string, Record<string, boolean | null>> = {};
  const put = (hash: string, cat: string, v: boolean | null) => {
    (out[hash] ??= {})[cat] = v;
  };
  for (const [hash, cats] of Object.entries(now)) {
    const before = saved[hash] ?? {};
    for (const [cat, v] of Object.entries(cats)) {
      if (before[cat] !== v) put(hash, cat, v);
    }
    for (const cat of Object.keys(before)) {
      if (!(cat in cats)) put(hash, cat, null);
    }
  }
  for (const [hash, cats] of Object.entries(saved)) {
    if (hash in now) continue;
    for (const cat of Object.keys(cats)) put(hash, cat, null);
  }
  return out;
}

export function isEmptyEventDelta(d: EventDelta): boolean {
  return [d.event, d.categories, d.labels, d.clocks, d.adjust, d.photoAdjust].every(
    (m) => !m || Object.keys(m).length === 0,
  );
}

/** A map with changes applied (`null` deletes). */
export function patched<T>(map: Record<string, T>, changes: Record<string, T | null> | undefined): Record<string, T> {
  if (!changes) return map;
  const next = { ...map };
  for (const [k, v] of Object.entries(changes)) {
    if (v === null) delete next[k];
    else next[k] = v;
  }
  return next;
}

/** The same for labels, per photo. */
export function patchedLabels(
  labels: Record<string, LabelOverrides>,
  changes: EventDelta["labels"],
): Record<string, LabelOverrides> {
  const next = { ...labels };
  for (const [hash, cats] of Object.entries(changes ?? {})) {
    next[hash] = patched(next[hash] ?? {}, cats);
    if (!Object.keys(next[hash]).length) delete next[hash];
  }
  return next;
}

/** Two unsaved event deltas as one (the later wins). */
export function mergeEventDeltas(a: EventDelta, b: EventDelta): EventDelta {
  const labels = { ...a.labels };
  for (const [h, cats] of Object.entries(b.labels ?? {})) labels[h] = { ...labels[h], ...cats };
  return {
    event: { ...a.event, ...b.event },
    categories: { ...a.categories, ...b.categories },
    clocks: { ...a.clocks, ...b.clocks },
    adjust: { ...a.adjust, ...b.adjust },
    photoAdjust: { ...a.photoAdjust, ...b.photoAdjust },
    labels,
  };
}
