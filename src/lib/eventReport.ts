import type { CategoryKind } from "./event";
import type { ExportPlan } from "./export";
import type { OrderedCategory } from "./labels";

/** One category in the report. */
export interface ReportRow {
  name: string;
  kind: CategoryKind;
  speaker?: string;
  title?: string;
  start?: string;
  end?: string;
  photos: number;
}

/** Numbers for the event's report: what the category folders hold. */
export interface EventReport {
  date?: string;
  /** Photos copied to the destination (ARW only too). */
  archived: number;
  /** Of those, photos with at least one category (and a JPG). */
  labelled: number;
  /** Photos in group categories. */
  group: number;
  /** The most faces on one photo (`file` has them); null while not counted,
   * left out when faces aren't counted at all. */
  people?: { count: number; file?: string } | null;
  rows: ReportRow[];
}

/** The words a report is written in (`event.report` in i18n). */
export interface ReportWords {
  heading: (date?: string) => string;
  archived: string;
  labelled: string;
  group: string;
  people: string;
  peopleValue: (n: number, file?: string) => string;
  peopleNone: string;
  categories: string;
  photos: (n: number) => string;
  kinds: Record<CategoryKind, string>;
  columns: { name: string; kind: string; speaker: string; title: string; start: string; end: string; photos: string };
}

export function buildReport(
  plan: ExportPlan,
  archived: number,
  categories: OrderedCategory[],
  date: string | undefined,
  people?: EventReport["people"],
): EventReport {
  const rows = categories.map((c) => ({
    name: c.name,
    kind: c.kind,
    speaker: c.speaker,
    title: c.title,
    start: c.start,
    end: c.end,
    photos: plan.counts[c.id] ?? 0,
  }));
  const group = rows.filter((r) => r.kind === "group").reduce((n, r) => n + r.photos, 0);
  return { date, archived, labelled: plan.items.length, group, people, rows };
}

/** One line per category: `Jan Kowalski, "Title", 10:00-10:45: 24 photos`. */
function describe(r: ReportRow, w: ReportWords): string {
  const parts = [r.name];
  if (r.speaker && r.speaker !== r.name) parts.push(r.speaker);
  if (r.title) parts.push(`"${r.title}"`);
  if (r.start) parts.push(r.end ? `${r.start}-${r.end}` : r.start);
  return `${parts.join(", ")}: ${w.photos(r.photos)}`;
}

function peopleText(p: EventReport["people"], w: ReportWords): string {
  return p ? w.peopleValue(p.count, p.file) : w.peopleNone;
}

/** The report as plain text, to paste into a write-up. */
export function reportText(r: EventReport, w: ReportWords): string {
  return [
    w.heading(r.date),
    `${w.archived}: ${r.archived}`,
    `${w.labelled}: ${r.labelled}`,
    `${w.group}: ${r.group}`,
    ...(r.people === undefined ? [] : [`${w.people}: ${peopleText(r.people, w)}`]),
    "",
    `${w.categories}:`,
    ...r.rows.map((row) => describe(row, w)),
  ].join("\n");
}

function cell(v: string | number | undefined): string {
  const s = v === undefined ? "" : String(v);
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The report as CSV for a spreadsheet: semicolons and a byte order mark, so
 * Excel with Polish settings opens it as it is. */
export function reportCsv(r: EventReport, w: ReportWords): string {
  const c = w.columns;
  const lines = [
    [c.name, c.kind, c.speaker, c.title, c.start, c.end, c.photos],
    ...r.rows.map((row) => [row.name, w.kinds[row.kind], row.speaker, row.title, row.start, row.end, row.photos]),
    [],
    [w.archived, "", "", "", "", "", r.archived],
    [w.labelled, "", "", "", "", "", r.labelled],
    [w.group, "", "", "", "", "", r.group],
    ...(r.people === undefined ? [] : [[w.people, "", r.people?.file, "", "", "", r.people?.count]]),
  ];
  return "\uFEFF" + lines.map((l) => l.map(cell).join(";")).join("\r\n") + "\r\n";
}
