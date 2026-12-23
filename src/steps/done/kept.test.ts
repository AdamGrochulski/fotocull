import { describe, expect, it } from "vitest";
import type { Decision } from "../../types/review";
import type { OrderedCategory } from "../../lib/labels";
import { countKept, firstUndecided, groupKept, hasEvent, keptIndices, rawTally, shortPath, type Choices } from "./kept";

const keep = (includeArw = false): Decision => ({ kind: "accept", newName: "", includeArw });
const reject: Decision = { kind: "reject", newName: "", includeArw: false };
const photo = (n: string, files = "jr") => ({
  baseName: n,
  hash: n,
  sourceDir: "/card",
  ...(files.includes("j") ? { jpgPath: `/card/${n}.JPG` } : {}),
  ...(files.includes("r") ? { arwPath: `/card/${n}.ARW` } : {}),
});
const clip = (n: string) => ({ baseName: n, hash: n, path: `/card/${n}.MP4`, sourceDir: "/card" });
const base: Choices = {
  photos: [photo("a"), photo("b", "j"), photo("c", "r"), photo("d")],
  decisions: [keep(true), keep(true), keep(true), reject],
  earlier: {},
  videos: [clip("v")],
  videoDecisions: [keep()],
  copyState: {},
};
const cat = (id: string, kind: OrderedCategory["kind"]) => ({ id, kind, name: id, order: 1 }) as OrderedCategory;

describe("what is kept", () => {
  it("counts a RAW only where it comes on top of a JPG", () => {
    expect(keptIndices(base)).toEqual({ photos: [0, 1, 2], clips: [0] });
    expect(countKept(base, undefined)).toEqual({ photos: 3, raw: 1, clips: 1 });
    expect(rawTally(base)).toEqual({ able: 1, on: 1 });
  });

  it("a photo copied earlier that gets its RAW counts as RAW", () => {
    const c: Choices = { ...base, earlier: { a: "noRaw" } };
    expect(countKept(c, undefined)).toEqual({ photos: 2, raw: 1, clips: 1 });
    expect(rawTally(c)).toEqual({ able: 0, on: 0 });
  });

  it("copied ones are counted apart", () => {
    const c: Choices = { ...base, copyState: { a: "copied", v: "copying" } };
    expect(countKept(c, undefined)).toEqual({ photos: 2, raw: 0, clips: 0 });
    expect(countKept(c, "copied")).toEqual({ photos: 1, raw: 1, clips: 0 });
    expect(countKept(c, "copying")).toEqual({ photos: 0, raw: 0, clips: 1 });
  });

  it("finds the first without a decision, clips last", () => {
    expect(firstUndecided(base)).toBeNull();
    expect(firstUndecided({ ...base, videoDecisions: [] })).toEqual({ media: "videos", index: 0 });
    expect(firstUndecided({ ...base, decisions: [keep()], videoDecisions: [] })).toEqual({ media: "photos", index: 1 });
  });
});

describe("groupKept", () => {
  const talk = cat("talk", "lecture");
  const label = { id: "talk", auto: true } as never;
  const HOUR = 3_600_000;

  it("groups by lecture, the rest by the grid's blocks", () => {
    const times = [0, 1000, 5 * HOUR, 5 * HOUR + 1000];
    const groups = groupKept([0, 1, 2, 3], [[label], [label], [], []], [talk], times, 30);
    expect(groups.map((g) => [g.category?.id, g.block?.startMs, g.photos])).toEqual([
      ["talk", undefined, [0, 1]],
      [undefined, 5 * HOUR, [2, 3]],
    ]);
  });

  it("without lectures and blocks all are together, times or not", () => {
    const groups = groupKept([0, 2], [[], [], []], [], [undefined, undefined, undefined], 0);
    expect(groups).toEqual([{ key: "b-0", category: undefined, block: undefined, photos: [0, 2] }]);
    expect(groupKept([], [], [], [], 30)).toEqual([]);
  });

  it("every kept photo is in one group", () => {
    for (let seed = 1; seed <= 100; seed++) {
      let x = seed;
      const random = (n: number) => (x = (x * 48271) % 2147483647) % n;
      const n = random(60);
      const all = Array.from({ length: n }, (_, i) => i);
      const kept = all.filter(() => random(3) > 0);
      const times = all.map((i) => (random(5) === 0 ? undefined : i * random(3) * HOUR));
      const groups = groupKept(kept, all.map(() => (random(2) ? [label] : [])), [talk], times, random(2) * 30);
      expect(groups.flatMap((g) => g.photos).sort((a, b) => a - b)).toEqual(kept);
      expect(new Set(groups.map((g) => g.key)).size).toBe(groups.length);
    }
  });
});

describe("hasEvent and shortPath", () => {
  it("a destination nobody set up has none", () => {
    expect(hasEvent({}, [], {})).toBe(false);
    expect(hasEvent({}, [], { a: { group: false } })).toBe(false);
    expect(hasEvent({}, [], { a: { group: true } })).toBe(true);
    expect(hasEvent({ template: "party" }, [], {})).toBe(true);
    expect(hasEvent({}, [cat("c-1", "custom")], {})).toBe(true);
  });

  it("shows the last two folders of any system", () => {
    expect(shortPath("/home/adam/Photos/Day 1/")).toBe("Photos / Day 1");
    expect(shortPath("D:\\Photos\\Day 1")).toBe("Photos / Day 1");
    expect(shortPath("/")).toBe("/");
  });
});
