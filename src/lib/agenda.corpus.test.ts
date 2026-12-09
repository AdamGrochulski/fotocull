import { describe, expect, it } from "vitest";
import { agendaDates, parseAgenda } from "./agenda";

/** Agendas the way people really paste them: from websites, Facebook
 * events, Google Docs tables, Markdown, in Polish and English. */
const rowsOf = (text: string) =>
  parseAgenda(text).rows.map((r) => [r.start, r.end, r.kind, r.speaker ?? "", r.title ?? ""]);

describe("agenda formats", () => {
  it("English, 12-hour clock, speaker with a company after a comma", () => {
    const text = [
      "Schedule",
      "9:00 AM - 9:30 AM  Registration & Coffee",
      "9:30 AM – 10:15 AM  Keynote: The Future of Cloud — Sarah Johnson, Google",
      "10:15 AM - 11:00 AM  Building with Gemini | Mark Lee (DeepMind)",
      "12:00 PM - 1:00 PM  Lunch",
      "1:00 - 2:00 PM  Panel: Women in Tech",
      "2pm-3pm Closing remarks",
    ].join("\n");
    expect(rowsOf(text)).toEqual([
      ["09:00", "09:30", "break", "", "Registration & Coffee"],
      ["09:30", "10:15", "lecture", "Sarah Johnson", "Keynote: The Future of Cloud"],
      ["10:15", "11:00", "lecture", "Mark Lee", "Building with Gemini"],
      ["12:00", "13:00", "break", "", "Lunch"],
      ["13:00", "14:00", "lecture", "", "Panel: Women in Tech"],
      ["14:00", "15:00", "lecture", "", "Closing remarks"],
    ]);
  });

  it("a table copied from Google Docs, with academic titles", () => {
    const text = [
      "Godzina\tPrelegent\tTemat",
      "10:00 - 10:45\tdr inż. Jan Kowalski\tSieci neuronowe w praktyce",
      "10:45 - 11:00\tPrzerwa kawowa\t",
      "11:00\t11:45\tAnna Nowak (Samsung)\tFlutter od zera",
      "11:45 - 12:30\tprof. dr hab. Ewa Zając i mgr Piotr Lis\tPanel o etyce AI",
    ].join("\n");
    expect(rowsOf(text)).toEqual([
      ["10:00", "10:45", "lecture", "dr inż. Jan Kowalski", "Sieci neuronowe w praktyce"],
      ["10:45", "11:00", "break", "", "Przerwa kawowa"],
      ["11:00", "11:45", "lecture", "Anna Nowak", "Flutter od zera"],
      ["11:45", "12:30", "lecture", "prof. dr hab. Ewa Zając i mgr Piotr Lis", "Panel o etyce AI"],
    ]);
  });

  it("a Facebook event: emoji first, quoted titles, the host in the sentence", () => {
    const text = [
      "Zapraszamy na Dzień Otwarty Koła! 🎉",
      "",
      "🕙 10:00 – Otwarcie konferencji",
      "🕥 10:30 – „Jak przetrwać pierwszy rok w IT” – Kamil Zieliński",
      "🍕 12:00 – Przerwa obiadowa",
      "🕐 13:00 – Warsztaty: Docker dla początkujących, prowadzi Ola Wiśniewska",
      "🎉 16:00 – Zakończenie i losowanie nagród",
    ].join("\n");
    expect(rowsOf(text)).toEqual([
      ["10:00", "10:30", "lecture", "", "Otwarcie konferencji"],
      ["10:30", "12:00", "lecture", "Kamil Zieliński", "Jak przetrwać pierwszy rok w IT"],
      ["12:00", "13:00", "break", "", "Przerwa obiadowa"],
      ["13:00", "16:00", "lecture", "Ola Wiśniewska", "Warsztaty: Docker dla początkujących"],
      ["16:00", "17:00", "lecture", "", "Zakończenie i losowanie nagród"],
    ]);
  });

  it("Markdown, durations in brackets, 'od ... do'", () => {
    const text = [
      "## Agenda",
      "- **10:00–10:45** — *Wprowadzenie do Rusta* — Piotr Nowak (45 min)",
      "- **11:00–11:45** — *Async w praktyce* — Maria Lis",
      "* od 12:00 do 12:30 Pytania z sali",
      "1) godz. 12:30 Networking",
    ].join("\n");
    expect(rowsOf(text)).toEqual([
      ["10:00", "10:45", "lecture", "Piotr Nowak", "Wprowadzenie do Rusta"],
      ["11:00", "11:45", "lecture", "Maria Lis", "Async w praktyce"],
      ["12:00", "12:30", "lecture", "", "Pytania z sali"],
      ["12:30", "13:30", "break", "", "Networking"],
    ]);
  });

  it("the speaker on the line under the time, before the title", () => {
    const text = ["10:00-10:45", "Jan Kowalski", "„Sieci neuronowe w praktyce”", "", "11:00-11:30", "Prelegent: Anna Nowak", "Grafy"].join("\n");
    expect(rowsOf(text)).toEqual([
      ["10:00", "10:45", "lecture", "Jan Kowalski", "Sieci neuronowe w praktyce"],
      ["11:00", "11:30", "lecture", "Anna Nowak", "Grafy"],
    ]);
  });

  it("two days under day headings", () => {
    const parsed = parseAgenda(
      [
        "Sobota, 5 grudnia 2026",
        "10:00-11:00 Jan Kowalski - Otwarcie",
        "11:00-12:00 Anna Nowak - Grafy",
        "",
        "Niedziela 6.12",
        "10:00-11:00 Piotr Lis - Warsztaty",
        "11:00 Zakończenie",
      ].join("\n"),
    );
    expect(parsed.rows.map((r) => [r.day, r.start, r.end, r.name])).toEqual([
      [0, "10:00", "11:00", "Jan Kowalski"],
      [0, "11:00", "12:00", "Anna Nowak"],
      [1, "10:00", "11:00", "Piotr Lis"],
      [1, "11:00", "12:00", "Zakończenie"],
    ]);
    expect(parsed.days).toEqual([
      { day: 5, month: 12, year: 2026 },
      { day: 6, month: 12, year: 2026 },
    ]);
    expect(parsed.date).toEqual({ day: 5, month: 12, year: 2026 });
    expect(agendaDates(parsed.days, "2026-12-05")).toEqual(["2026-12-05", "2026-12-06"]);
    // The same hours on two days don't overlap.
    expect(parsed.warnings).toEqual([]);
  });

  it("leaves out text that only mentions times", () => {
    const text = [
      "Rejestracja na miejscu rusza o 10:00, więc najlepiej przyjść na start.",
      "Wydarzenie trwa w godz. 10:00-19:00 w Starej Kotłowni.",
      "10:00-11:00 Jan Kowalski - Otwarcie",
      "Liczba miejsc ograniczona: 30 osób.",
    ].join("\n");
    expect(rowsOf(text)).toEqual([["10:00", "11:00", "lecture", "Jan Kowalski", "Otwarcie"]]);
  });

  it("numbered days without dates follow the first", () => {
    const parsed = parseAgenda("Dzień 1\n10:00-11:00 Jan Kowalski\nDzień 2\n10:00-11:00 Anna Nowak");
    expect(parsed.rows.map((r) => r.day)).toEqual([0, 1]);
    expect(agendaDates(parsed.days, "2026-12-31")).toEqual(["2026-12-31", "2027-01-01"]);
  });
});

describe("agenda tables", () => {
  it("a Markdown table with a header, names it can't tell", () => {
    const text = [
      "| Godzina | Sala | Prelegent | Temat |",
      "|---|---|---|---|",
      "| 10:00-10:45 | SK108 | xiang li | Kubernetes Basics |",
      "| 10:45-11:00 | Hol |  | Przerwa |",
      "| 11:00-11:45 | SK108 | Anna Nowak | AI 101 |",
    ].join("\n");
    expect(rowsOf(text)).toEqual([
      ["10:00", "10:45", "lecture", "xiang li", "Kubernetes Basics"],
      ["10:45", "11:00", "break", "", "Przerwa"],
      ["11:00", "11:45", "lecture", "Anna Nowak", "AI 101"],
    ]);
  });
});
