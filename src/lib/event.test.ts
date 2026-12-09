import { describe, expect, it } from "vitest";
import { diffLabels, isEmptyEventDelta } from "./event";

describe("diffLabels", () => {
  it("lists new, changed and cleared labels per photo and category", () => {
    const saved = { a: { partners: true, group: true }, b: { "l-1": false } };
    const now = { a: { partners: false }, c: { group: true } };
    expect(diffLabels(saved, now)).toEqual({
      a: { partners: false, group: null },
      b: { "l-1": null },
      c: { group: true },
    });
  });

  it("is empty when nothing changed", () => {
    const labels = diffLabels({ a: { partners: true } }, { a: { partners: true } });
    expect(labels).toEqual({});
    expect(isEmptyEventDelta({ labels })).toBe(true);
    expect(isEmptyEventDelta({ labels: { a: { group: true } } })).toBe(false);
  });
});
