import { describe, expect, it } from "vitest";
import { buildReport, reportCsv, reportText } from "./eventReport";
import type { ExportPlan } from "./export";
import type { OrderedCategory } from "./labels";
import * as common from "../i18n/sections/common";
import { en, pl } from "../i18n/sections/event";

const cats = [
  { id: "partners", key: 1, kind: "partners", name: "Partnerzy", order: 0 },
  { id: "group", key: 2, kind: "group", name: "Grupowe", order: 1 },
  {
    id: "kow",
    key: 3,
    kind: "lecture",
    name: "Jan Kowalski",
    speaker: "Jan Kowalski",
    title: 'Sieci; "neuronowe"',
    start: "10:00",
    end: "10:45",
    order: 2,
  },
  { id: "now", key: 4, kind: "lecture", name: "Anna Nowak", speaker: "Anna Nowak", order: 3 },
] as unknown as OrderedCategory[];

const plan = {
  items: [{}, {}, {}, {}],
  counts: { partners: 1, group: 2, kow: 3 },
} as unknown as ExportPlan;

describe("event report", () => {
  const report = buildReport(plan, 10, cats, "2026-10-13");

  it("counts every category, the group photos and the archive", () => {
    expect(report.archived).toBe(10);
    expect(report.labelled).toBe(4);
    expect(report.group).toBe(2);
    expect(report.rows.map((r) => r.photos)).toEqual([1, 2, 3, 0]);
  });

  it("reads as text", () => {
    const text = reportText(report, { ...pl.report, photos: common.pl.photos, kinds: pl.kinds });
    expect(text.split("\n")).toEqual([
      "Podsumowanie wydarzenia 2026-10-13",
      "Zdjęcia w archiwum: 10",
      "Zdjęcia z kategorią: 4",
      "Zdjęcia grupowe: 2",
      "",
      "Kategorie:",
      "Partnerzy: 1 zdjęcie",
      "Grupowe: 2 zdjęcia",
      'Jan Kowalski, "Sieci; "neuronowe"", 10:00-10:45: 3 zdjęcia',
      "Anna Nowak: 0 zdjęć",
    ]);
    expect(text).not.toMatch(/[\u2013\u2014]/);
  });

  it("makes CSV Excel opens as it is", () => {
    const csv = reportCsv(report, { ...en.report, photos: common.en.photos, kinds: en.kinds });
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines[0]).toBe("Category;Kind;Speaker;Title;Start;End;Photos");
    expect(lines[3]).toBe('Jan Kowalski;talk;Jan Kowalski;"Sieci; ""neuronowe""";10:00;10:45;3');
    expect(lines[6]).toBe("Photos in the archive;;;;;;10");
    expect(lines[lines.length - 1]).toBe("");
    expect(csv).not.toContain("participants");
  });

  it("adds the estimate of people once faces are counted", () => {
    const words = { ...pl.report, photos: common.pl.photos, kinds: pl.kinds };
    const counted = buildReport(plan, 10, cats, "2026-10-13", { count: 42, file: "DSC01234.JPG" });
    expect(reportText(counted, words).split("\n")[4]).toBe(
      "Szacowana liczba uczestników: ok. 42 (najwięcej twarzy na jednym zdjęciu: DSC01234.JPG)",
    );
    const waiting = buildReport(plan, 10, cats, undefined, null);
    expect(reportText(waiting, words).split("\n")[4]).toBe("Szacowana liczba uczestników: jeszcze nie policzono");
    const csv = reportCsv(counted, { ...en.report, photos: common.en.photos, kinds: en.kinds }).split("\r\n");
    expect(csv[csv.length - 2]).toBe("Estimated participants;;DSC01234.JPG;;;;42");
  });
});
