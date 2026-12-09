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
  it("a trip on a new destination brings only its own categories, in its order", () => {
    const list = apply({}, templateCategories("trip", [], names));
    expect(list.map((c) => c.id)).toEqual(TEMPLATES.trip);
    expect(list.map((c) => c.name)).toEqual(["Group", "Landscapes", "Sights", "Food"]);
    expect(list.find((c) => c.id === "group")?.kind).toBe("group");
    expect(list.map((c) => c.key)).toEqual([1, 2, 3, 4]);
  });

  it("adds what is missing, keeps what is there, and places breaks last", () => {
    const stored: Record<string, Category> = {
      group: { kind: "group", name: "Grupowe", order: 0 },
      "c-1": { kind: "custom", name: "Ania", order: 1 },
      "l-1": { kind: "lecture", name: "Kowalski", start: "10:00", end: "11:00", order: 2 },
    };
    const patch = templateCategories("bigEvent", orderCategories(stored), names);
    expect(patch.group).toBeUndefined();
    const list = apply(stored, patch);
    expect(list.map((c) => c.id)).toEqual(["group", "c-1", "partners", "stands", "posters", "merch", "l-1", "breaks"]);
    expect(list.find((c) => c.id === "group")?.name).toBe("Grupowe");
    // Picking it again changes nothing.
    expect(templateCategories("bigEvent", list, names)).toEqual({});
  });

  it("once a kind is picked, built-ins are no longer added by themselves", () => {
    const stored: Record<string, Category> = { group: { kind: "group", name: "Group", order: 0 } };
    expect(Object.keys(withBuiltins(stored, builtin))).toEqual(["partners", "group", "breaks"]);
    expect(Object.keys(withBuiltins(stored, builtin, "trip"))).toEqual(["group"]);
    expect(missingBuiltins(stored, builtin, "trip")).toEqual({});
    expect(Object.keys(missingBuiltins(stored, builtin))).toEqual(["partners", "breaks"]);
  });

  it("switching kinds drops only the other kind's untouched categories", () => {
    const plNames = pl.templates.categories as Record<TemplateCategoryId, string>;
    const stored: Record<string, Category> = {
      ...templateCategories("smallEvent", [], plNames),
      moments: { kind: "custom", name: "Moments", order: 5 },
      merch: { kind: "custom", name: "Koszulki", order: 6 },
      "c-1": { kind: "custom", name: "Ania", order: 7 },
    };
    const list = orderCategories(stored);
    const drop = unusedFromOthers("trip", list, [names, plNames], (id) => id === "audience");
    // talk: unused, from the other kind. audience: has photos. group: trip has it too.
    // moments: unused. merch: renamed. Ania: own.
    expect(drop.sort()).toEqual(["moments", "talk"]);
  });

  it("only events with talks show the agenda prompt", () => {
    expect(usesAgenda(undefined)).toBe(true);
    expect(usesAgenda("bigEvent")).toBe(true);
    expect(usesAgenda("smallEvent")).toBe(true);
    expect(usesAgenda("party")).toBe(false);
    expect(usesAgenda("trip")).toBe(false);
  });
});
