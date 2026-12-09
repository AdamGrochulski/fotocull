import { describe, expect, it } from "vitest";
import { estimatePeople, suggestsGroup } from "./faces";

describe("suggestsGroup", () => {
  const group = [{ id: "group", auto: false }];
  it("suggests from the threshold on, unless already a group photo or turned down", () => {
    expect(suggestsGroup(8, undefined, [], 8)).toBe(true);
    expect(suggestsGroup(7, undefined, [], 8)).toBe(false);
    expect(suggestsGroup(undefined, undefined, [], 8)).toBe(false);
    expect(suggestsGroup(12, { group: true }, group, 8)).toBe(false);
    expect(suggestsGroup(12, { group: false }, [], 8)).toBe(false);
    // Other categories don't matter.
    expect(suggestsGroup(12, { partners: true }, [{ id: "partners", auto: false }], 8)).toBe(true);
  });
});

describe("estimatePeople", () => {
  it("takes the photo with the most faces and says how many were counted", () => {
    const counts: Record<string, number> = { a: 3, b: 41, c: 12 };
    expect(estimatePeople(["a", "b", "c", "d"], (h) => counts[h])).toEqual({ count: 41, hash: "b", counted: 3 });
  });

  it("gives nothing without faces", () => {
    expect(estimatePeople(["a", "b"], (h) => (h === "a" ? 0 : undefined))).toBeUndefined();
    expect(estimatePeople([], () => 5)).toBeUndefined();
  });
});
