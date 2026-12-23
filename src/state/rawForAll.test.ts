import { describe, expect, it } from "vitest";
import { rawForAllChange } from "./rawForAll";

const kept = (...raw: boolean[]) => raw.map((r, index) => ({ index, hash: `h${index}`, raw: r }));

describe("rawForAllChange", () => {
  it("gives the RAW to those without, and takes it back from those only", () => {
    const on = rawForAllChange(true, kept(true, false, false), new Set());
    expect(on).toEqual({ indices: [1, 2], byAll: new Set(["h1", "h2"]) });
    expect(rawForAllChange(false, kept(true, true, true), on.byAll)).toEqual({ indices: [1, 2], byAll: new Set() });
  });

  it("takes it from all when every one was chosen by hand", () => {
    expect(rawForAllChange(false, kept(true, true), new Set()).indices).toEqual([0, 1]);
  });

  it("does nothing for no photos", () => {
    for (const on of [true, false]) expect(rawForAllChange(on, [], new Set(["x"])).indices).toEqual([]);
  });

  it("on and off again is where it was, unless that was all", () => {
    for (let bits = 0; bits < 2 ** 7; bits++) {
      const start = Array.from({ length: 7 }, (_, i) => (bits & (1 << i)) !== 0);
      if (start.every(Boolean)) continue;
      const on = rawForAllChange(true, kept(...start), new Set());
      const all = start.map((r, i) => r || on.indices.includes(i));
      expect(all.every(Boolean)).toBe(true);
      const off = rawForAllChange(false, kept(...all), on.byAll);
      expect(all.map((r, i) => r && !off.indices.includes(i))).toEqual(start);
    }
  });
});
