import type { Category, CategoryKind } from "./event";
import { addCategories, type OrderedCategory } from "./labels";

/** What kind of event a destination holds. Picking one sets up its
 * categories; nothing else depends on it, and every category can still be
 * renamed, moved or deleted. */
export type TemplateId = "bigEvent" | "smallEvent" | "party" | "trip";

export const TEMPLATE_IDS: readonly TemplateId[] = ["bigEvent", "smallEvent", "party", "trip"];

/** Categories a template brings. Their ids are fixed, so two computers that
 * pick the same type label into the same categories. */
export type TemplateCategoryId =
  | "partners"
  | "stands"
  | "posters"
  | "merch"
  | "group"
  | "breaks"
  | "talk"
  | "audience"
  | "moments"
  | "landscapes"
  | "sights"
  | "food";

const KINDS: Record<TemplateCategoryId, CategoryKind> = {
  partners: "partners",
  stands: "custom",
  posters: "custom",
  merch: "custom",
  group: "group",
  breaks: "breaks",
  talk: "custom",
  audience: "custom",
  moments: "custom",
  landscapes: "custom",
  sights: "custom",
  food: "custom",
};

export const TEMPLATES: Record<TemplateId, readonly TemplateCategoryId[]> = {
  bigEvent: ["partners", "stands", "posters", "merch", "group", "breaks"],
  smallEvent: ["talk", "audience", "group"],
  party: ["group", "moments"],
  trip: ["group", "landscapes", "sights", "food"],
};

/** Whether the agenda (lectures by time) is part of this kind of event. */
export function usesAgenda(template: TemplateId | undefined): boolean {
  return template === undefined || template === "bigEvent" || template === "smallEvent";
}

export function isTemplateId(v: unknown): v is TemplateId {
  return typeof v === "string" && (TEMPLATE_IDS as readonly string[]).includes(v);
}

/** The categories to store when picking `template`: those it brings that
 * aren't there yet (named in the language shown now), placed where they
 * belong, and the others that move to make room. */
export function templateCategories(
  template: TemplateId,
  list: OrderedCategory[],
  names: Record<TemplateCategoryId, string>,
): Record<string, Category> {
  const have = new Set(list.map((c) => c.id));
  const added = TEMPLATES[template]
    .filter((id) => !have.has(id))
    .map((id) => ({ id, category: { kind: KINDS[id], name: names[id], order: 0 } as Category }));
  return added.length ? addCategories(list, added) : {};
}

/** Categories of other kinds of event that can go when `template` is picked:
 * made by a kind, still under the name it gave them (in either language), and
 * never used, by hand or by time. Own ones and lectures always stay. */
export function unusedFromOthers(
  template: TemplateId,
  list: OrderedCategory[],
  names: readonly Record<TemplateCategoryId, string>[],
  used: (id: string) => boolean,
): string[] {
  const keep = new Set<string>(TEMPLATES[template]);
  return list
    .filter((c) => c.id in KINDS && !keep.has(c.id) && c.kind !== "lecture")
    .filter((c) => names.some((n) => n[c.id as TemplateCategoryId] === c.name) && !used(c.id))
    .map((c) => c.id);
}
