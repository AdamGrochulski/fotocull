import { describe, expect, it } from "vitest";
import { orderCategories, type Label, type Slot } from "../../../lib/labels";
import type { Item } from "./model";
import { daysOf, headingOf, partsByLecture, partsByTime, sectionsOf } from "./sections";

const at = (s: string) => Date.parse(`2026-10-15T${s}Z`);
const lecture = (name: string, order: number) => ({ kind: "lecture" as const, name, order });
const categories = orderCategories({
  one: lecture("One", 0),
  two: lecture("Two", 1),
  later: lecture("No time set", 2),
  breaks: { kind: "breaks", name: "Breaks", order: 3 },
  stage: { kind: "custom", name: "Stage", order: 4 },
});
const slots: Slot[] = [
  { id: "two", startMs: at("11:00"), endMs: at("12:00"), dayMs: 0 },
  { id: "one", startMs: at("10:00"), endMs: at("10:45"), dayMs: 0 },
];
const auto = (id: string): Label[] => [{ id, auto: true }];
const items = (n: number): Item[] => Array.from({ length: n }, (_, i) => ({ index: i, frames: [i] }));

describe("parts by lecture", () => {
  it("lectures in time order, with what was before, between and after", () => {
    const times = ["09:00", "10:10", "10:50", "10:55", "11:30", "13:00"].map(at);
    const labels = [[], auto("one"), auto("breaks"), auto("breaks"), auto("two"), auto("breaks")];
    const { of, parts } = partsByLecture(times, labels, categories, slots);
    expect(of).toEqual([0, 1, 2, 2, 3, 4]);
    expect(parts.map((p) => [p.name, p.category])).toEqual([
      [undefined, undefined],
      ["One", "one"],
      ["Breaks", undefined],
      ["Two", "two"],
      ["Breaks", undefined],
    ]);
    // A lecture by its agenda, a break by its photos.
    expect([parts[1].startMs, parts[1].endMs]).toEqual([at("10:00"), at("10:45")]);
    expect([parts[2].startMs, parts[2].endMs]).toEqual([at("10:50"), at("10:55")]);
  });

  it("a lecture given by hand wins over the time, and photos from two cameras don't split it", () => {
    const times = ["10:10", "11:30", "10:12", "11:31"].map(at);
    const byHand: Label[] = [{ id: "one", auto: false }, { id: "stage", auto: false }];
    const { of, parts } = partsByLecture(times, [auto("one"), byHand, auto("one"), auto("two")], categories, slots);
    expect(of).toEqual([0, 0, 0, 1]);
    expect(parts.map((p) => p.name)).toEqual(["One", "Two"]);
  });

  it("a lecture without a time comes after those with one, photos without a time last", () => {
    const { of, parts } = partsByLecture([undefined, at("10:10"), at("11:10")], [[], auto("later"), auto("two")], categories, slots);
    expect(of).toEqual([2, 1, 0]);
    expect(parts.map((p) => p.name)).toEqual(["Two", "No time set", undefined]);
    expect(headingOf(parts[2], 1, "en")).toEqual({ name: undefined });
  });

  it("a pause is called breaks only if all of it is", () => {
    const { parts } = partsByLecture(["12:10", "12:20"].map(at), [auto("breaks"), []], categories, slots);
    expect(parts).toHaveLength(1);
    expect(parts[0].name).toBeUndefined();
  });

  it("nothing for nothing", () => {
    expect(partsByLecture([], [], categories, slots)).toEqual({ of: [], parts: [] });
  });
});

describe("sectionsOf", () => {
  it("puts every tile under its part and leaves out empty parts", () => {
    const parts = partsByTime(["08:00", "08:10", "12:00", "15:00"].map(at), 60);
    const shown = items(4).filter((it) => it.index !== 2);
    const sections = sectionsOf(shown, parts);
    expect(sections.map((s) => s.photos)).toEqual([[0, 1], [3]]);
    // Made from all photos: a filter doesn't rename them.
    expect(sections.map((s) => s.key)).toEqual(["t0", "t3"]);
  });

  it("keeps every photo once, for any mix of labels and times", () => {
    let x = 7;
    const next = (n: number) => (x = (x * 48271) % 2147483647) % n;
    for (let k = 0; k < 100; k++) {
      const n = next(50);
      const times = Array.from({ length: n }, () => (next(6) ? at("08:00") + next(400) * 60_000 : undefined));
      const labels = times.map(() => (next(3) ? auto(categories[next(categories.length)].id) : []));
      for (const parts of [partsByLecture(times, labels, categories, slots), partsByTime(times, 30), null]) {
        const sections = sectionsOf(items(n), parts);
        expect(sections.flatMap((s) => s.photos).sort((a, b) => a - b)).toEqual(items(n).map((it) => it.index));
        expect(new Set(sections.map((s) => s.key)).size).toBe(sections.length);
      }
    }
  });
});

describe("headingOf", () => {
  const part = { key: "a", startMs: at("10:00"), endMs: at("10:45") };
  it("a name with the time, the day too when there are several", () => {
    expect(headingOf({ ...part, name: "One" }, 1, "en-GB")).toEqual({ name: "One", time: "10:00-10:45" });
    expect(headingOf({ ...part, name: "One" }, 2, "en-GB")).toEqual({ name: "One", time: "Thu 15 Oct, 10:00-10:45" });
    expect(headingOf(part, 1, "en-GB")).toEqual({ name: "Thu 15 Oct, 10:00-10:45" });
  });

  it("counts the days of the parts that have a time", () => {
    expect(daysOf([part, { key: "b" }, { key: "c", startMs: part.startMs + 86_400_000 }])).toBe(2);
    expect(daysOf([])).toBe(0);
  });
});
