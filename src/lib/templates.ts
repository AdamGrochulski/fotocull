import type { Category, CategoryKind } from "./event";
import { addCategories, strip, type OrderedCategory } from "./labels";

/** What kind of event a destination holds. Picking one sets up its
 * categories; nothing else depends on it, and every category can still be
 * renamed, moved or deleted. */
export type TemplateId = "bigEvent" | "smallEvent" | "party" | "trip";

export const TEMPLATE_IDS: readonly TemplateId[] = ["bigEvent", "smallEvent", "party", "trip"];

/** Categories the kinds of event bring. Their ids are fixed, so two computers
 * that pick the same kind label into the same categories. Partners, group and
 * breaks are the built-ins events had before kinds existed. */
export type TemplateCategoryId =
  // big event
  | "partners"
  | "stands"
  | "posters"
  | "merch"
  | "audience"
  | "networking"
  | "team"
  | "group"
  | "breaks"
  // small event
  | "speaker"
  | "questions"
  // party
  | "portraits"
  | "candid"
  | "food"
  // trip
  | "landscapes"
  | "sights"
  | "streets"
  | "road";

const KINDS: Record<TemplateCategoryId, CategoryKind> = {
  partners: "partners",
  stands: "custom",
  posters: "custom",
  merch: "custom",
  audience: "custom",
  networking: "custom",
  team: "custom",
  group: "group",
  breaks: "breaks",
  speaker: "custom",
  questions: "custom",
  portraits: "custom",
  candid: "custom",
  food: "custom",
  landscapes: "custom",
  sights: "custom",
  streets: "custom",
  road: "custom",
};

/** Each kind's categories, in the order they get keys 1-9. A big event's
 * lectures come from the agenda and go between these and Breaks. */
export const TEMPLATES: Record<TemplateId, readonly TemplateCategoryId[]> = {
  bigEvent: ["partners", "stands", "posters", "merch", "audience", "networking", "team", "group", "breaks"],
  smallEvent: ["speaker", "audience", "questions", "networking", "group"],
  party: ["group", "portraits", "candid", "food"],
  trip: ["group", "portraits", "landscapes", "sights", "streets", "food", "road"],
};

/** Whether the agenda (lectures by time) is part of this kind of event. An
 * event from before kinds existed had it. */
export function usesAgenda(template: TemplateId | undefined): boolean {
  return template === undefined || template === "bigEvent";
}

/** Whether photos get lectures by time: as set, else as the kind has it. */
export function agendaOn(info: { template?: TemplateId; agenda?: boolean }): boolean {
  return info.agenda ?? usesAgenda(info.template);
}

/** The day lectures are matched on, or none while the agenda is off. */
export function agendaDay(info: { template?: TemplateId; agenda?: boolean; date?: string }): string | undefined {
  return agendaOn(info) ? info.date : undefined;
}

export function isTemplateId(v: unknown): v is TemplateId {
  return typeof v === "string" && (TEMPLATE_IDS as readonly string[]).includes(v);
}

/** A category a kind of event made (not one of yours, not a lecture). */
export function isStockCategory(id: string): id is TemplateCategoryId {
  return Object.prototype.hasOwnProperty.call(KINDS, id);
}

type Names = Record<TemplateCategoryId, string>;

/** Still under the name a kind gave it, in any language. */
function untouched(c: OrderedCategory, all: readonly Names[]): boolean {
  return isStockCategory(c.id) && all.some((n) => n[c.id as TemplateCategoryId] === c.name);
}

/** The categories to store when picking `template`: those it brings that
 * aren't there yet, placed where they belong, the others that move to make
 * room, and those still under a kind's name in another language, renamed to
 * the one shown now (`names`; `all` holds every language's). */
export function templateCategories(
  template: TemplateId,
  list: OrderedCategory[],
  names: Names,
  all: readonly Names[] = [names],
): Record<string, Category> {
  const renamed: Record<string, Category> = {};
  const current = list.map((c) => {
    if (!untouched(c, all) || c.name === names[c.id as TemplateCategoryId]) return c;
    const next = { ...c, name: names[c.id as TemplateCategoryId] };
    renamed[c.id] = strip(next);
    return next;
  });
  const have = new Set(list.map((c) => c.id));
  const added = TEMPLATES[template]
    .filter((id) => !have.has(id))
    .map((id) => ({ id, category: { kind: KINDS[id], name: names[id], order: 0 } as Category }));
  const moved = added.length ? addCategories(current, added) : {};
  return { ...renamed, ...moved };
}

/** Categories of other kinds of event that can go when `template` is picked:
 * made by a kind, still under the name it gave them (in any language), and
 * never used, by hand or by time. Own ones and lectures always stay. */
export function unusedFromOthers(
  template: TemplateId,
  list: OrderedCategory[],
  all: readonly Names[],
  used: (id: string) => boolean,
): string[] {
  const keep = new Set<string>(TEMPLATES[template]);
  return list.filter((c) => !keep.has(c.id) && untouched(c, all) && !used(c.id)).map((c) => c.id);
}
