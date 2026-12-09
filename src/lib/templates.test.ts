import { describe, expect, it } from "vitest";
import type { Category } from "./event";
import { missingBuiltins, orderCategories, withBuiltins } from "./labels";
import { TEMPLATES, templateCategories, unusedFromOthers, usesAgenda, type TemplateCategoryId } from "./templates";
import { en, pl } from "../i18n/sections/event";

const names = en.templates.categories as Record<TemplateCategoryId, string>;
const builtin = en.builtin;

function apply(stored: Record<string, Category>, patch: Record<string, Category>) {
  return orderCategories({ ...stored, ...patch });
}

describe("event templates", () => {
  const plNames = pl.templates.categories as Record<TemplateCategoryId, string>;
  const all = [names, plNames];

  it("a trip on a new destination brings only its own categories, in its order", () => {
    const list = apply({}, templateCategories("trip", [], names));
    expect(list.map((c) => c.id)).toEqual(TEMPLATES.trip);
    expect(list.map((c) => c.name)).toEqual(["Group", "Portraits", "Landscapes", "Sights", "Streets", "Food", "On the way"]);
    expect(list.find((c) => c.id === "group")?.kind).toBe("group");
    expect(list.map((c) => c.key)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("every kind fits on the keys 1-9, and the built-ins keep their names", () => {
    for (const ids of Object.values(TEMPLATES)) expect(ids.length).toBeLessThanOrEqual(9);
    for (const id of ["partners", "group", "breaks"] as const) {
      expect(names[id]).toBe(en.builtin[id]);
      expect(plNames[id]).toBe(pl.builtin[id]);
    }
  });

  it("adds what is missing, keeps what is there, and places breaks last", () => {
    const stored: Record<string, Category> = {
      group: { kind: "group", name: "Grupa", order: 0 },
      "c-1": { kind: "custom", name: "Ania", order: 1 },
      "l-1": { kind: "lecture", name: "Kowalski", start: "10:00", end: "11:00", order: 2 },
    };
    const patch = templateCategories("bigEvent", orderCategories(stored), names, all);
    expect(patch.group).toBeUndefined();
    const list = apply(stored, patch);
    expect(list.map((c) => c.id)).toEqual([
      "group",
      "c-1",
      "partners",
      "stands",
      "posters",
      "merch",
      "audience",
      "networking",
      "team",
      "l-1",
      "breaks",
    ]);
    expect(list.find((c) => c.id === "group")?.name).toBe("Grupa");
    // Picking it again changes nothing.
    expect(templateCategories("bigEvent", list, names, all)).toEqual({});
  });

  it("picking again names untouched categories in the language shown", () => {
    const stored = templateCategories("party", [], names);
    stored.candid = { ...stored.candid, name: "Luzne" };
    const patch = templateCategories("party", orderCategories(stored), plNames, all);
    expect(Object.fromEntries(Object.entries(patch).map(([id, c]) => [id, c.name]))).toEqual({
      group: "Grupowe",
      portraits: "Portrety",
      food: "Jedzenie",
    });
    expect(patch.group.order).toBe(stored.group.order);
  });

  it("once a kind is picked, built-ins are no longer added by themselves", () => {
    const stored: Record<string, Category> = { group: { kind: "group", name: "Group", order: 0 } };
    expect(Object.keys(withBuiltins(stored, builtin))).toEqual(["partners", "group", "breaks"]);
    expect(Object.keys(withBuiltins(stored, builtin, "trip"))).toEqual(["group"]);
    expect(missingBuiltins(stored, builtin, "trip")).toEqual({});
    expect(Object.keys(missingBuiltins(stored, builtin))).toEqual(["partners", "breaks"]);
  });

  it("switching kinds drops only the other kind's untouched categories", () => {
    const stored: Record<string, Category> = {
      ...templateCategories("smallEvent", [], plNames),
      candid: { kind: "custom", name: "Candid", order: 5 },
      merch: { kind: "custom", name: "Koszulki", order: 6 },
      "c-1": { kind: "custom", name: "Ania", order: 7 },
    };
    const list = orderCategories(stored);
    const drop = unusedFromOthers("trip", list, all, (id) => id === "audience");
    // speaker, questions, networking: unused, from the other kind. audience:
    // has photos. group: a trip has it too. candid: unused. merch: renamed.
    // Ania: own.
    expect(drop.sort()).toEqual(["candid", "networking", "questions", "speaker"]);
  });

  it("only events with talks show the agenda prompt", () => {
    expect(usesAgenda(undefined)).toBe(true);
    expect(usesAgenda("bigEvent")).toBe(true);
    expect(usesAgenda("smallEvent")).toBe(false);
    expect(usesAgenda("party")).toBe(false);
    expect(usesAgenda("trip")).toBe(false);
  });
});
