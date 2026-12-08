import { describe, expect, it } from "vitest";
import { commonDate, parseAgenda, planImport } from "./agenda";
import { orderCategories } from "./labels";

describe("parseAgenda", () => {
  it("reads times with any dash, speaker and title", () => {
    const { rows, unparsed } = parseAgenda(
      [
        "10:00-10:45 Jan Kowalski - Sieci neuronowe",
        "10:45 – 11:30 Anna Nowak – Grafy",
        "11.30—12.15 Piotr Wiśniewski — Kompilatory",
        "12:15 ‒ 13:00 Ewa Zając | Bazy danych",
        "13:00 do 13:30 Ola Lis: Testy",
      ].join("\n"),
    );
    expect(unparsed).toEqual([]);
    expect(rows.map((r) => [r.start, r.end, r.speaker, r.title])).toEqual([
      ["10:00", "10:45", "Jan Kowalski", "Sieci neuronowe"],
      ["10:45", "11:30", "Anna Nowak", "Grafy"],
      ["11:30", "12:15", "Piotr Wiśniewski", "Kompilatory"],
      ["12:15", "13:00", "Ewa Zając", "Bazy danych"],
      ["13:00", "13:30", "Ola Lis", "Testy"],
    ]);
    expect(rows.every((r) => r.kind === "lecture")).toBe(true);
  });

  it("keeps double-barrelled names whole and takes a line without a title", () => {
    const { rows } = parseAgenda("9:05-9:50 Anna Nowak-Kowalska\n10:00–10:30 Jan Kowalski");
    expect(rows[0]).toMatchObject({ start: "09:05", end: "09:50", name: "Anna Nowak-Kowalska" });
    expect(rows[0].title).toBeUndefined();
    expect(rows[1]).toMatchObject({ start: "10:00", end: "10:30", name: "Jan Kowalski" });
  });

  it("skips bullets and numbering, lists lines without a time", () => {
    const { rows, unparsed } = parseAgenda("Program\n\n1. 10:00-10:45 Jan Kowalski\n• 11:00-11:45 Anna Nowak\n- 12:00-12:30 Ola Lis");
    expect(rows.map((r) => r.name)).toEqual(["Jan Kowalski", "Anna Nowak", "Ola Lis"]);
    expect(unparsed).toEqual([{ line: 1, text: "Program" }]);
  });

  it("ends an item with only a start where the next one starts", () => {
    const { rows, warnings } = parseAgenda("10:00 Jan Kowalski - Wstęp\n10:30 - Anna Nowak\n11:00 Ola Lis");
    expect(rows.map((r) => [r.start, r.end, r.endGuessed ?? false, r.name])).toEqual([
      ["10:00", "10:30", true, "Jan Kowalski"],
      ["10:30", "11:00", true, "Anna Nowak"],
      ["11:00", undefined, false, "Ola Lis"],
    ]);
    expect(warnings).toEqual([{ kind: "noEnd", line: 3 }]);
  });

  it("marks breaks", () => {
    const { rows } = parseAgenda("10:45-11:00 Przerwa kawowa\n12:00-13:00 Lunch\n13:00-13:45 Jan Kowalski");
    expect(rows.map((r) => r.kind)).toEqual(["break", "break", "lecture"]);
  });

  it("warns about overlaps and an end before the start", () => {
    const { warnings } = parseAgenda("10:00-11:00 A\n10:30-11:30 B\n12:00-11:00 C");
    expect(warnings).toContainEqual({ kind: "overlap", line: 2, other: 1 });
    expect(warnings).toContainEqual({ kind: "endBeforeStart", line: 3 });
  });

  it("rejects impossible times", () => {
    expect(parseAgenda("25:00-26:00 Nikt").rows).toEqual([]);
  });

  it("puts the speaker after the title when asked", () => {
    const { rows } = parseAgenda("10:00-10:45 Sieci neuronowe - Jan Kowalski", true);
    expect(rows[0]).toMatchObject({ speaker: "Jan Kowalski", title: "Sieci neuronowe", name: "Jan Kowalski" });
  });
});

describe("planImport", () => {
  const existing = orderCategories({
    kow: { kind: "lecture", name: "Jan Kowalski", speaker: "Jan Kowalski", start: "10:00", end: "10:45", order: 2 },
    now: { kind: "lecture", name: "Nowak", speaker: "Anna Nowak", start: "11:00", end: "11:45", order: 3 },
    lis: { kind: "lecture", name: "Ola Lis", speaker: "Ola Lis", start: "12:00", end: "12:30", order: 4 },
    partners: { kind: "partners", name: "Partnerzy", order: 0 },
  });

  it("keeps lectures by speaker, then by start, and lists the rest", () => {
    const { rows } = parseAgenda(
      "10:15-11:00 JAN KOWALSKI - Nowy tytuł\n11:00-11:45 Anna Nowak\n12:00-12:30 Zastępstwo\n13:00-13:30 Ewa Zając",
    );
    const plan = planImport(rows, existing);
    expect(plan.keep.map((k) => [k.id, k.category.start, k.category.name, k.changed])).toEqual([
      ["kow", "10:15", "JAN KOWALSKI", true],
      ["now", "11:00", "Nowak", false],
      ["lis", "12:00", "Zastępstwo", true],
    ]);
    expect(plan.add.map((a) => [a.category.name, a.line])).toEqual([["Ewa Zając", 4]]);
    expect(plan.remove).toEqual([]);
  });

  it("removes lectures that are gone, matching names without Polish letters", () => {
    const { rows } = parseAgenda("10:00-10:45 Jan Kowalski\n11:00-11:45 anna nowak");
    const plan = planImport(rows, existing);
    expect(plan.keep.map((k) => k.id)).toEqual(["kow", "now"]);
    expect(plan.remove.map((c) => c.id)).toEqual(["lis"]);
  });
});

describe("commonDate", () => {
  it("takes the day most photos were taken on", () => {
    expect(commonDate(["2026-10-13T10:00:00", "2026-10-13T11:00:00", "2026-10-12T23:00:00", null])).toBe(
      "2026-10-13",
    );
    expect(commonDate([])).toBeUndefined();
  });
});
