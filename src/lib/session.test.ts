import { describe, expect, it } from "vitest";
import { diffDecisions, isEmptyDelta } from "./session";

const accept = { kind: "accept" as const, includeArw: false, newName: "" };
const reject = { kind: "reject" as const, includeArw: false, newName: "" };

describe("diffDecisions", () => {
  it("lists new, changed and cleared decisions", () => {
    const saved = { a: accept, b: reject, c: accept };
    const now = { a: accept, b: accept, d: reject };
    expect(diffDecisions(saved, now)).toEqual({ b: accept, c: null, d: reject });
  });

  it("sees a changed name or ARW choice", () => {
    expect(diffDecisions({ a: accept }, { a: { ...accept, newName: "Ania" } })).toEqual({
      a: { ...accept, newName: "Ania" },
    });
    expect(diffDecisions({ a: accept }, { a: { ...accept, includeArw: true } })).toEqual({
      a: { ...accept, includeArw: true },
    });
  });

  it("is empty when nothing changed", () => {
    const delta = { photos: diffDecisions({ a: accept }, { a: { ...accept } }), videos: {}, names: [] };
    expect(isEmptyDelta(delta)).toBe(true);
  });
});
