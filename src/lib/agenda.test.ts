import { describe, expect, it } from "vitest";
import { commonDate, findDate, looksLikePeople, parseAgenda, planImport } from "./agenda";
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

  it("ends an item with only a start where the next one starts, the last after an hour", () => {
    const { rows, warnings } = parseAgenda("10:00 Jan Kowalski - Wstęp\n10:30 - Anna Nowak\n11:00 Ola Lis");
    expect(rows.map((r) => [r.start, r.end, r.endGuessed ?? false, r.name])).toEqual([
      ["10:00", "10:30", true, "Jan Kowalski"],
      ["10:30", "11:00", true, "Anna Nowak"],
      ["11:00", "12:00", true, "Ola Lis"],
    ]);
    expect(warnings).toEqual([]);
  });

  it("finds a speaker named in the text and leaves the description out", () => {
    const text = [
      "Join us for an exciting day at our \"Build with AI: Workshops & Hackathon\" event!",
      "",
      "9:30: Start of the registration",
      "",
      "10:00 - 11:30: Google Cloud Intro with GCP: Get acquainted with the basics of Google Cloud Platform by Tomasz Porożyński",
      "",
      "11:45 - 12:45: Google AI Studio with GCP: Explore the power of Google AI Studio, a tool that makes AI development accessible - by Tomasz Porożyński",
      "",
      "12:45 - 13:30: Refreshing lunch break with pizza at no costs!",
      "",
      "13:30 - 16:30: Hackathon - Apply your new skills in a team environment using Google Cloud and AI - by Tomasz Porożyński",
      "",
      "17:00: Announcement of Results - Celebrate the achievements of all participants!  This event is a perfect opportunity.",
      "",
      "Call to Action: Don't miss this chance. Sign up now!",
    ].join("\n");
    const { rows, warnings } = parseAgenda(text);
    expect(rows.map((r) => [r.start, r.end, r.kind, r.name, r.speaker ?? "", r.title ?? ""])).toEqual([
      ["09:30", "10:00", "break", "Start of the registration", "", "Start of the registration"],
      ["10:00", "11:30", "lecture", "Google Cloud Intro with GCP", "Tomasz Porożyński", "Google Cloud Intro with GCP"],
      ["11:45", "12:45", "lecture", "Google AI Studio with GCP", "Tomasz Porożyński", "Google AI Studio with GCP"],
      ["12:45", "13:30", "break", "Refreshing lunch break with pizza at no costs!", "", "Refreshing lunch break with pizza at no costs!"],
      ["13:30", "16:30", "lecture", "Hackathon", "Tomasz Porożyński", "Hackathon"],
      ["17:00", "18:00", "lecture", "Announcement of Results", "", "Announcement of Results"],
    ]);
    expect(warnings).toEqual([]);
  });

  it("takes a speaker in brackets or after prowadzi", () => {
    const { rows } = parseAgenda("10:00-11:00 Wstęp do Rusta (Jan Kowalski)\n11:00-12:00 Warsztaty z Figmy, prowadzi: Anna Nowak");
    expect(rows.map((r) => [r.speaker, r.title])).toEqual([
      ["Jan Kowalski", "Wstęp do Rusta"],
      ["Anna Nowak", "Warsztaty z Figmy"],
    ]);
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

  it("tells the speaker by the names, whichever comes first", () => {
    const { rows } = parseAgenda("10:00-10:45 Sieci neuronowe - Jan Kowalski\n11:00-11:45 Anna Nowak - Grafy");
    expect(rows[0]).toMatchObject({ speaker: "Jan Kowalski", title: "Sieci neuronowe", name: "Jan Kowalski" });
    expect(rows[1]).toMatchObject({ speaker: "Anna Nowak", title: "Grafy" });
  });

  it("reads an event's description: rooms, lines under the time, emoji, parallel talks", () => {
    const text = [
      "DevFest: GDG Days to całodniowa konferencja.",
      "",
      "W sobotę 5.12, w godz. 10:00-19:00, w Starej Kotłowni PW pokażemy technologię od kuchni. 🚀",
      "📅 Program",
      "10:00-11:00 | Hol | Rejestracja",
      "11:00-11:30 | SK108 | Otwarcie wydarzenia",
      "",
      "11:30-13:30 | SK108",
      "SRE for AI: How Google Keeps AI Systems Reliable and Performant",
      "Bruno Sienkiewicz oraz Jan Grzybowski (Google)",
      "W erze AI dużo zasobów idzie na nowe funkcje. Jak to wygląda w firmie, która obsługuje setki milionów użytkowników?",
      "",
      "13:30-14:00 | Przerwa",
      "15:00-16:00 | SK107A | Pizza i networking 🍕",
      "",
      "16:00-17:30 | SK103 | równolegle",
      "Nie zdawaj sesji w pojedynkę - zbuduj swojego pierwszego agenta AI",
      "Ilona Pietras (Google Developer Expert)",
      "",
      "17:45-18:15 | SK108 | równolegle",
      "Everything Sucks: How to Make It Suck Less",
      "Seán Messenger | prelekcja po angielsku",
      "Ever looked at an app and thought it seemed designed to NOT work?",
      "18:30-19:00 | SK107A | Kahoot z nagrodami 🏆",
      "",
      "Program może się jeszcze zmienić. Widzimy się 5.12! 👋",
    ].join("\n");
    const { rows, date } = parseAgenda(text);
    expect(rows.map((r) => [r.start, r.end, r.kind, r.name, r.title ?? ""])).toEqual([
      ["10:00", "11:00", "break", "Rejestracja", "Rejestracja"],
      ["11:00", "11:30", "lecture", "Otwarcie wydarzenia", "Otwarcie wydarzenia"],
      [
        "11:30",
        "13:30",
        "lecture",
        "Bruno Sienkiewicz oraz Jan Grzybowski",
        "SRE for AI: How Google Keeps AI Systems Reliable and Performant",
      ],
      ["13:30", "14:00", "break", "Przerwa", "Przerwa"],
      ["15:00", "16:00", "break", "Pizza i networking", "Pizza i networking"],
      ["16:00", "17:30", "lecture", "Ilona Pietras", "Nie zdawaj sesji w pojedynkę - zbuduj swojego pierwszego agenta AI"],
      ["17:45", "18:15", "lecture", "Seán Messenger", "Everything Sucks: How to Make It Suck Less"],
      ["18:30", "19:00", "lecture", "Kahoot z nagrodami", "Kahoot z nagrodami"],
    ]);
    expect(date).toEqual({ day: 5, month: 12 });
  });

  it("knows people from titles", () => {
    expect(looksLikePeople("Ernest Mołczan")).toBe(true);
    expect(looksLikePeople("Anna Nowak-Kowalska (Google)")).toBe(true);
    expect(looksLikePeople("Bruno Sienkiewicz oraz Jan Grzybowski (Google)")).toBe(true);
    expect(looksLikePeople("JAN KOWALSKI")).toBe(true);
    expect(looksLikePeople("Everything Sucks: How to Make It Suck Less")).toBe(false);
    expect(looksLikePeople("Lessons from a Spanner misconfiguration outage")).toBe(false);
    expect(looksLikePeople("Kowalski")).toBe(false);
    expect(looksLikePeople("AI Agents 101 with JetBrains")).toBe(false);
  });
});

describe("findDate", () => {
  it("finds a day, not a time", () => {
    expect(findDate("Konferencja 2026-12-05 w PW")).toEqual({ day: 5, month: 12, year: 2026 });
    expect(findDate("w sobotę 05.12.2026 od 10.00")).toEqual({ day: 5, month: 12, year: 2026 });
    expect(findDate("Zapraszamy 13 października o 10:00")).toEqual({ day: 13, month: 10, year: undefined });
    expect(findDate("Join us on December 5th, 2026")).toEqual({ day: 5, month: 12, year: 2026 });
    expect(findDate("od 10.30 do 11.45, potem 10.12-11.00")).toBeUndefined();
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
