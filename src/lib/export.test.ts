import { describe, expect, it } from "vitest";
import { planExport, type ArchivePhoto } from "./export";
import type { Category } from "./event";
import { DEFAULT_PATTERN } from "./naming";

const cats: Record<string, Category> = {
  partners: { kind: "partners", name: "Partnerzy", order: 0 },
  breaks: { kind: "breaks", name: "Przerwy", order: 1000 },
  kow: { kind: "lecture", name: "Jan Kowalski", speaker: "Jan Kowalski", start: "10:00", end: "10:45", order: 2 },
};
const naming = { pattern: DEFAULT_PATTERN, ascii: true };
const at = (t: string) => ({ capturedAt: `2026-10-13T${t}` });

describe("planExport", () => {
  it("puts each archived JPG in every category it has, in order of time", () => {
    const archive: ArchivePhoto[] = [
      { hash: "b", jpg: "jpg/B.JPG", present: true, meta: at("10:30:00") },
      { hash: "a", jpg: "jpg/A.JPG", present: true, meta: at("10:05:00") },
      { hash: "c", jpg: "jpg/C.JPG", present: true, meta: at("12:00:00") },
    ];
    const plan = planExport(archive, new Map(), { b: { partners: true } }, cats, {}, "2026-10-13", naming);
    expect(plan.items).toEqual([
      { hash: "a", places: [{ folder: "Jan Kowalski", name: "Kowalski_001" }] },
      {
        hash: "b",
        places: [
          { folder: "Partnerzy", name: "Partnerzy_001" },
          { folder: "Jan Kowalski", name: "Kowalski_002" },
        ],
      },
      { hash: "c", places: [{ folder: "Przerwy", name: "Przerwy_001" }] },
    ]);
    expect(plan.counts).toEqual({ kow: 2, partners: 1, breaks: 1 });
    expect(plan.names.kow).toEqual(["Kowalski_001", "Kowalski_002"]);
  });

  it("uses the scan's EXIF and the camera's offset", () => {
    const archive: ArchivePhoto[] = [{ hash: "a", jpg: "jpg/A.JPG", present: true }];
    const scan = new Map([["a", { ...at("09:30:00"), model: "ILCE-6000" }]]);
    const plan = planExport(archive, scan, {}, cats, { "ILCE-6000": { offsetSec: 3600 } }, "2026-10-13", naming);
    expect(plan.items).toEqual([{ hash: "a", places: [{ folder: "Jan Kowalski", name: "Kowalski_001" }] }]);
  });

  it("counts what can't go in a folder", () => {
    const archive: ArchivePhoto[] = [
      { hash: "raw", jpg: null, present: false, meta: at("10:10:00") },
      { hash: "none", jpg: "jpg/N.JPG", present: true, meta: { capturedAt: "2026-10-14T10:00:00" } },
    ];
    const labels = { raw: { partners: true }, later: { partners: true }, off: { kow: false } };
    const plan = planExport(archive, new Map(), labels, cats, {}, "2026-10-13", naming);
    expect(plan.items).toEqual([]);
    expect(plan.rawOnly).toBe(1);
    expect(plan.notCopied).toBe(1);
  });

  it("fills the date and the archive name, and numbers past the clock's day", () => {
    const archive: ArchivePhoto[] = [
      { hash: "a", jpg: "unique/jpg/Ania_1.JPG", present: true, meta: at("10:05:00") },
      { hash: "b", jpg: "jpg/DSC2.JPG", present: true },
    ];
    const labels = { a: { partners: true }, b: { partners: true } };
    const plan = planExport(archive, new Map(), labels, cats, {}, "2026-10-13", { pattern: "{date}_{orig}", ascii: false });
    expect(plan.items.map((i) => i.places[0].name)).toEqual(["2026-10-13_Ania_1", "2026-10-13_DSC2"]);
  });

  it("gives each place its category's correction, or the photo's own", () => {
    const archive: ArchivePhoto[] = [
      { hash: "a", jpg: "jpg/A.JPG", present: true, meta: at("10:05:00") },
      { hash: "b", jpg: "jpg/B.JPG", present: true, meta: at("10:06:00") },
    ];
    const labels = { a: { partners: true }, b: { partners: true } };
    const warm = { ev: 0, temp: 20, tint: 0, contrast: 0, angle: 0 };
    const level = { ev: 0, temp: 0, tint: 0, contrast: 0, angle: 1.5 };
    const plan = planExport(archive, new Map(), labels, cats, {}, "2026-10-13", naming, {
      adjust: { partners: warm },
      photoAdjust: { b: level },
    });
    expect(plan.items.map((i) => i.places[0].adjust)).toEqual([warm, level]);
    const plain = planExport(archive, new Map(), labels, cats, {}, "2026-10-13", naming);
    expect(plain.items[0].places[0]).not.toHaveProperty("adjust");
  });
});
