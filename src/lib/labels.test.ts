import { describe, expect, it } from "vitest";
import type { Category } from "./event";
import {
  addCategories,
  autoCategory,
  cameraKey,
  correctedMs,
  effectiveLabels,
  initials,
  lectureSlots,
  missingBuiltins,
  orderCategories,
  parseLocal,
  resetAutoPatch,
  togglePatch,
  withBuiltins,
} from "./labels";

const names = { partners: "Partnerzy", group: "Grupowe", breaks: "Przerwy" };
const cats: Record<string, Category> = withBuiltins(
  {
    kow: { kind: "lecture", name: "Jan Kowalski", start: "10:00", end: "10:45", order: 2 },
    now: { kind: "lecture", name: "Anna Nowak", start: "11:00", end: "11:45", order: 3 },
    pan: { kind: "lecture", name: "Panel", start: "11:15", end: "11:30", order: 4 },
  },
  names,
);
const date = "2026-10-13";
const slots = lectureSlots(cats, date);
const at = (time: string) => parseLocal(`${date}T${time}`);

describe("automatic category", () => {
  it("puts a photo in the lecture whose slot holds it", () => {
    expect(autoCategory(at("10:00:00"), slots, date)).toBe("kow");
    expect(autoCategory(at("10:44:59"), slots, date)).toBe("kow");
  });

  it("gives breaks between slots and nothing on other days", () => {
    expect(autoCategory(at("10:45:00"), slots, date)).toBe("breaks");
    expect(autoCategory(at("08:00:00"), slots, date)).toBe("breaks");
    expect(autoCategory(parseLocal("2026-10-14T10:10:00"), slots, date)).toBeUndefined();
    expect(autoCategory(undefined, slots, date)).toBeUndefined();
  });

  it("prefers the slot that started last when they overlap", () => {
    expect(autoCategory(at("11:20:00"), slots, date)).toBe("pan");
    expect(autoCategory(at("11:35:00"), slots, date)).toBe("now");
  });

  it("does nothing without an agenda or a date", () => {
    expect(autoCategory(at("10:10:00"), [], date)).toBeUndefined();
    expect(lectureSlots(cats, undefined)).toEqual([]);
  });

  it("moves a photo by its camera's offset", () => {
    const meta = { capturedAt: `${date}T09:30:00`, model: "ILCE-6000" };
    expect(autoCategory(correctedMs(meta, {}), slots, date)).toBe("breaks");
    // The camera was an hour behind (left on winter time).
    const clocks = { "ILCE-6000": { offsetSec: 3600 } };
    expect(autoCategory(correctedMs(meta, clocks), slots, date)).toBe("kow");
    const subSecond = { capturedAt: `${date}T09:59:59.750`, model: "ILCE-6000" };
    expect(autoCategory(correctedMs(subSecond, clocks), slots, date)).toBe("breaks");
    // Another camera keeps its own time.
    expect(autoCategory(correctedMs({ ...meta, model: "Pixel 7" }, clocks), slots, date)).toBe("breaks");
  });

  it("runs a slot past midnight", () => {
    const late = lectureSlots({ x: { kind: "lecture", name: "Noc", start: "23:30", end: "00:30", order: 0 } }, date);
    expect(autoCategory(parseLocal("2026-10-14T00:10:00"), late, date)).toBe("x");
  });
});

describe("cameraKey", () => {
  it("uses the serial number when there is one", () => {
    expect(cameraKey({ model: "ILCE-6000", serial: "3912345" })).toBe("ILCE-6000#3912345");
    expect(cameraKey({ model: "ILCE-6000" })).toBe("ILCE-6000");
    expect(cameraKey(null)).toBe("?");
  });
});

describe("effective labels", () => {
  it("shows the automatic lecture next to labels given by hand", () => {
    expect(effectiveLabels({ partners: true }, "kow", cats)).toEqual([
      { id: "partners", auto: false },
      { id: "kow", auto: true },
    ]);
  });

  it("drops the automatic lecture once a lecture is set by hand", () => {
    expect(effectiveLabels({ now: true }, "kow", cats)).toEqual([{ id: "now", auto: false }]);
  });

  it("keeps it off when taken off by hand, also after the agenda changes", () => {
    expect(effectiveLabels({ kow: false }, "kow", cats)).toEqual([]);
    expect(effectiveLabels({ kow: false }, "now", cats)).toEqual([]);
  });

  it("ignores labels of deleted categories", () => {
    expect(effectiveLabels({ gone: true, group: true }, undefined, cats)).toEqual([{ id: "group", auto: false }]);
    // A deleted lecture taken off by hand no longer blocks the clock.
    expect(effectiveLabels({ gone: false }, "kow", cats)).toEqual([{ id: "kow", auto: true }]);
  });
});

describe("toggling", () => {
  it("remembers a lecture taken off, drops other entries", () => {
    expect(togglePatch(true, "group", cats)).toEqual({ group: true });
    // Off by hand is remembered for the group too: no face-count suggestion again.
    expect(togglePatch(false, "group", cats)).toEqual({ group: false });
    expect(togglePatch(false, "partners", cats)).toEqual({ partners: null });
    expect(togglePatch(false, "kow", cats)).toEqual({ kow: false });
    expect(togglePatch(false, "breaks", cats)).toEqual({ breaks: false });
  });

  it("gives lectures and breaks back to the clock, keeps the rest", () => {
    expect(resetAutoPatch({ kow: false, now: true, partners: true, gone: true }, cats)).toEqual({
      kow: null,
      now: null,
      gone: null,
    });
  });
});

describe("category list", () => {
  it("orders the built-ins, own ones and lectures, keys for the first nine", () => {
    const list = orderCategories(cats);
    expect(list.map((c) => c.id)).toEqual(["partners", "group", "kow", "now", "pan", "breaks"]);
    expect(list.map((c) => c.key)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("puts a new own category before the lectures and a lecture by its time", () => {
    const list = orderCategories(cats);
    const changed = addCategories(list, [
      { id: "own", category: { kind: "custom", name: "Scena", order: 0 } },
      { id: "early", category: { kind: "lecture", name: "Otwarcie", start: "09:00", end: "09:30", order: 0 } },
    ]);
    const after = orderCategories({ ...cats, ...changed });
    expect(after.map((c) => c.id)).toEqual(["partners", "group", "own", "early", "kow", "now", "pan", "breaks"]);
  });

  it("saves built-ins that were never stored", () => {
    expect(Object.keys(missingBuiltins({}, names))).toEqual(["partners", "group", "breaks"]);
    expect(Object.keys(missingBuiltins({ group: cats.group }, names))).toEqual(["partners", "breaks"]);
  });

  it("makes two letters for a badge", () => {
    expect(initials("Jan Kowalski")).toBe("JK");
    expect(initials("Scena")).toBe("SC");
  });
});

describe("lectures on several days", () => {
  it("puts each lecture on its own day, breaks on both", () => {
    const two = lectureSlots(
      {
        a: { kind: "lecture", name: "A", start: "10:00", end: "11:00", date: "2026-12-05", order: 0 },
        b: { kind: "lecture", name: "B", start: "10:00", end: "11:00", date: "2026-12-06", order: 1 },
      },
      "2026-12-05",
    );
    expect(autoCategory(parseLocal("2026-12-05T10:30:00"), two, "2026-12-05")).toBe("a");
    expect(autoCategory(parseLocal("2026-12-06T10:30:00"), two, "2026-12-05")).toBe("b");
    expect(autoCategory(parseLocal("2026-12-06T12:30:00"), two, "2026-12-05")).toBe("breaks");
    expect(autoCategory(parseLocal("2026-12-07T10:30:00"), two, "2026-12-05")).toBeUndefined();
  });
});
