import { describe, expect, it } from "vitest";
import type { Decision } from "../../../types/review";
import { abilitiesOf, buildItems, inCategory, labelsOf, passes, positions, shareOf, statusOf, tileFor, type Filter } from "./model";
import { NONE, ranged, selectedOf, toggled } from "./selection";

const keep: Decision = { kind: "accept", includeArw: false, newName: "" };
const reject: Decision = { ...keep, kind: "reject" };
const all = () => true;

/** Numbers that look random and are the same every time. */
function numbers(seed: number) {
  let x = seed;
  return () => (x = (x * 48271) % 2147483647) / 2147483647;
}

describe("passes", () => {
  const shown = (d: Decision | undefined, status: Parameters<typeof passes>[1], copiedToo = false) =>
    (["all", "undecided", "kept", "rejected", "copied", "rejectedEarlier", "noRaw"] as Filter[]).filter((f) => passes(d, status, f, copiedToo));

  it("puts each photo under the filters it belongs to", () => {
    expect(shown(undefined, undefined)).toEqual(["all", "undecided"]);
    expect(shown(keep, undefined)).toEqual(["all", "kept"]);
    expect(shown(reject, "copying")).toEqual(["all", "rejected"]);
    expect(shown(keep, "copied")).toEqual(["copied"]);
    expect(shown(keep, "copied", true)).toEqual(["all", "copied"]);
    expect(shown(undefined, "rejected", true)).toEqual(["rejectedEarlier"]);
    expect(shown(undefined, "noRaw")).toEqual(["noRaw"]);
  });

  it("a RAW just added counts as copied", () => {
    expect(statusOf("copied", "noRaw")).toBe("copied");
    expect(statusOf("copying", "noRaw")).toBe("noRaw");
    expect(statusOf(undefined, undefined)).toBeUndefined();
  });
});

describe("inCategory", () => {
  it("any, none, suggested or one", () => {
    const labels = [{ id: "a", auto: true }];
    expect(inCategory(labels, false, "any")).toBe(true);
    expect(inCategory(labels, false, "none")).toBe(false);
    expect(inCategory(undefined, false, "none")).toBe(true);
    expect(inCategory(labels, true, "suggested")).toBe(true);
    expect(inCategory(labels, false, { id: "a" })).toBe(true);
    expect(inCategory(labels, false, { id: "b" })).toBe(false);
  });
});

describe("buildItems", () => {
  const bursts = [[0], [1, 2, 3], [4, 5]];

  it("folds bursts and opens those asked for", () => {
    expect(buildItems(bursts, all, true, new Set([4]))).toEqual([
      { index: 0, frames: [0], burst: undefined },
      { index: 1, frames: [1, 2, 3], burst: { size: 3, nth: 1, first: 1 } },
      { index: 4, frames: [4], burst: { size: 2, nth: 1, first: 4 } },
      { index: 5, frames: [5], burst: { size: 2, nth: 2, first: 4 } },
    ]);
    expect(buildItems(bursts, all, false, new Set()).map((it) => it.frames)).toEqual([[0], [1], [2], [3], [4], [5]]);
  });

  it("counts only the frames the filter shows; one alone is a plain photo", () => {
    const items = buildItems(bursts, (i) => i !== 1 && i !== 4, true, new Set());
    expect(items.map((it) => [it.index, it.frames, it.burst?.size])).toEqual([
      [0, [0], undefined],
      [2, [2, 3], 2],
      [5, [5], undefined],
    ]);
  });

  it("shows every photo that passes exactly once, whatever is folded", () => {
    for (let k = 1; k <= 100; k++) {
      const next = numbers(k);
      const groups: number[][] = [];
      for (let i = 0; i < 60; ) groups.push(Array.from({ length: 1 + Math.floor(next() * 5) }, () => i++));
      const shown = groups.flat().filter(() => next() < 0.7);
      const set = new Set(shown);
      const items = buildItems(groups, (i) => set.has(i), next() < 0.7, new Set(groups.map((g) => g[0]).filter(() => next() < 0.3)));
      expect(items.flatMap((it) => it.frames)).toEqual(shown);
      const at = positions(items);
      for (const i of shown) expect(items[at.get(i)!].frames).toContain(i);
      // And a place for every photo, shown or not.
      for (const i of groups.flat()) {
        const pos = tileFor(items, at, i);
        if (shown.length === 0) expect(pos).toBe(-1);
        else if (set.has(i)) expect(pos).toBe(at.get(i));
        else expect(items[pos]).toBeDefined();
      }
    }
  });
});

describe("tileFor", () => {
  it("falls to the next photo in shooting order, whatever order the tiles are in", () => {
    const items = [7, 9, 2, 4].map((index) => ({ index, frames: [index] }));
    const at = positions(items);
    expect(tileFor(items, at, 9)).toBe(1);
    expect(tileFor(items, at, 3)).toBe(3);
    expect(tileFor(items, at, 5)).toBe(0);
    expect(tileFor(items, at, 50)).toBe(1);
    expect(tileFor([], new Map(), 0)).toBe(-1);
  });
});

describe("shareOf and abilitiesOf", () => {
  it("counts a burst frame by frame", () => {
    expect(shareOf([0, 1, 2], [keep, reject, undefined], [])).toEqual({ keep: 1, reject: 1, of: 3 });
  });

  it("earlier sessions count too; without its RAW a photo is open until it is queued", () => {
    expect(shareOf([0], [undefined], ["copied"]).keep).toBe(1);
    expect(shareOf([0], [undefined], ["rejected"]).reject).toBe(1);
    expect(shareOf([0], [undefined], ["noRaw"])).toEqual({ keep: 0, reject: 0, of: 1 });
    expect(shareOf([0], [keep], ["noRaw"]).keep).toBe(1);
  });

  it("sorts photos by what can be done", () => {
    expect(abilitiesOf([0, 1, 2, 3, 4], [undefined, "rejected", "noRaw", "copied", "copying"])).toEqual({
      open: [0],
      restorable: [1],
      noRaw: [2],
    });
  });
});

describe("labelsOf", () => {
  it("joins the frames' categories; by time only if all got it by time", () => {
    const labels = [[{ id: "a", auto: true }], [{ id: "a", auto: false }, { id: "b", auto: true }]];
    expect(labelsOf([0, 1, 2], labels)).toEqual([{ id: "a", auto: false }, { id: "b", auto: true }]);
  });
});

describe("the selection", () => {
  const items = buildItems([[0], [1, 2, 3], [4], [5]], all, true, new Set());

  it("takes the current photo along with the first one marked", () => {
    expect([...toggled(NONE, items, 0, 2)]).toEqual([0, 4]);
    expect([...toggled(NONE, items, 2, 2)]).toEqual([4]);
    expect([...toggled(new Set([0, 4]), items, 2, 2)]).toEqual([0]);
    expect(toggled(new Set([4]), items, 2, 2).size).toBe(0);
    expect([...toggled(NONE, [], -1, 0)]).toEqual([]);
  });

  it("marks a folded burst whole, both ways", () => {
    expect([...toggled(new Set([0]), items, 0, 1)]).toEqual([0, 1, 2, 3]);
    expect(selectedOf(new Set([2]), items)).toEqual([1, 2, 3]);
    expect([...toggled(new Set([2]), items, 0, 1)]).toEqual([]);
  });

  it("reaches from one tile to another in either direction", () => {
    expect([...ranged(items, 0, 1)]).toEqual([0, 1, 2, 3]);
    expect([...ranged(items, 3, 2)]).toEqual([4, 5]);
    expect([...ranged(items, 1, 1)]).toEqual([1, 2, 3]);
  });

  it("leaves out what is not shown", () => {
    expect(selectedOf(new Set([0, 99]), items)).toEqual([0]);
    expect(selectedOf(new Set([99]), items)).toEqual([]);
  });
});
