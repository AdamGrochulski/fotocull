import type { Category } from "./event";
import type { OrderedCategory } from "./labels";

/** What a line of the agenda becomes: a lecture (a category), a break (no
 * category: photos then go to Breaks anyway), or nothing. */
export type RowKind = "lecture" | "break" | "skip";

export interface AgendaRow {
  /** Line number in the pasted text, from 1. */
  line: number;
  /** `HH:MM`. */
  start: string;
  end?: string;
  /** The end was taken from the next item's start. */
  endGuessed?: boolean;
  speaker?: string;
  title?: string;
  /** Speaker, else title: the category's name. */
  name: string;
  kind: RowKind;
}

export type AgendaWarning =
  | { kind: "overlap"; line: number; other: number }
  | { kind: "endBeforeStart"; line: number }
  | { kind: "noEnd"; line: number };

export interface AgendaParse {
  rows: AgendaRow[];
  /** Lines with text that don't start with a time. */
  unparsed: { line: number; text: string }[];
  warnings: AgendaWarning[];
}

const TIME = String.raw`(\d{1,2})[:.h](\d{2})`;
/** Any dash people put between two times or before a name, or a tilde. */
const DASHES = "-‐‑‒–—―−~";
const HEAD = new RegExp(String.raw`^${TIME}(?:\s*(?:[${DASHES}]|do|to|until)\s*${TIME})?`, "i");
const BULLET = /^\s*(?:[-*•·▪◦‣]+|\d{1,2}[.)])\s+/;
/** Between the times and the name: dashes, a colon, a bar, a comma. */
const LEAD = new RegExp(String.raw`^[\s${DASHES}|:,;]+`);
/** Between speaker and title: a dash with spaces around it (so double-barrelled
 * names stay whole), a bar, a tab, or a colon followed by a space. */
const SPLIT = new RegExp(String.raw`\s+[${DASHES}|]\s+|\s*\t\s*|:\s+`);
const BREAK_WORDS = /\b(przerwa|break|lunch|obiad|kawa|coffee|catering|poczestunek|rejestracja|registration)\b/;

function hhmm(h: string, m: string): string | undefined {
  const hour = Number(h);
  const min = Number(m);
  if (hour > 24 || min > 59 || (hour === 24 && min > 0)) return undefined;
  return `${String(hour).padStart(2, "0")}:${m}`;
}

/** Lowercase, without Polish letters' tails and extra spaces: for matching. */
export function plain(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "L")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function minutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Read an agenda pasted line by line, e.g. `10:00-10:45 Jan Kowalski - Title`.
 * Any dash (or "do"/"to") between the times, `10.00` as well as `10:00`, a
 * title or not, bullets and numbering in front. An item with only a start ends
 * where the next one starts. `swap`: the title comes before the speaker.
 */
export function parseAgenda(text: string, swap = false): AgendaParse {
  const rows: AgendaRow[] = [];
  const unparsed: { line: number; text: string }[] = [];
  text.split(/\r?\n/).forEach((raw, k) => {
    const line = k + 1;
    const body = raw.replace(BULLET, "").trim();
    if (!body) return;
    const m = HEAD.exec(body);
    const start = m && hhmm(m[1], m[2]);
    if (!m || !start) {
      unparsed.push({ line, text: raw.trim() });
      return;
    }
    const end = m[3] !== undefined ? hhmm(m[3], m[4]) : undefined;
    const rest = body.slice(m[0].length).replace(LEAD, "").trim();
    const cut = SPLIT.exec(rest);
    let speaker = (cut ? rest.slice(0, cut.index) : rest).trim() || undefined;
    let title = cut ? rest.slice(cut.index + cut[0].length).trim() || undefined : undefined;
    if (swap && title) [speaker, title] = [title, speaker];
    const name = speaker ?? title ?? start;
    const kind: RowKind = BREAK_WORDS.test(plain(rest)) ? "break" : "lecture";
    rows.push({ line, start, end, speaker, title, name, kind });
  });

  // Open-ended items run until the next one starts.
  const warnings: AgendaWarning[] = [];
  rows.forEach((r, i) => {
    if (r.end) return;
    const next = rows.slice(i + 1).find((n) => minutes(n.start) > minutes(r.start));
    if (next) {
      r.end = next.start;
      r.endGuessed = true;
    } else {
      warnings.push({ kind: "noEnd", line: r.line });
    }
  });
  for (const r of rows) {
    if (r.end && minutes(r.end) <= minutes(r.start)) warnings.push({ kind: "endBeforeStart", line: r.line });
  }
  const lectures = rows.filter((r) => r.kind === "lecture" && r.end);
  lectures.forEach((a, i) => {
    for (const b of lectures.slice(i + 1)) {
      if (minutes(a.start) < minutes(b.end!) && minutes(b.start) < minutes(a.end!)) {
        warnings.push({ kind: "overlap", line: b.line, other: a.line });
      }
    }
  });
  return { rows, unparsed, warnings };
}

/** What saving the agenda does to the lecture categories. */
export interface ImportPlan {
  /** Lectures that were there already (labels kept), with their new values. */
  keep: { id: string; category: Category; changed: boolean; line: number }[];
  /** New lectures. */
  add: { category: Category; line: number }[];
  /** Lectures no longer in the agenda. */
  remove: OrderedCategory[];
}

function lectureFrom(row: AgendaRow): Category {
  return {
    kind: "lecture",
    name: row.name,
    ...(row.speaker ? { speaker: row.speaker } : {}),
    ...(row.title ? { title: row.title } : {}),
    start: row.start,
    ...(row.end ? { end: row.end } : {}),
    order: 0,
  };
}

/**
 * Match the agenda's lectures to the lectures there are: by speaker (or name),
 * then by start time. Matched ones keep their id and so their labels, and a
 * name changed by hand.
 */
export function planImport(rows: AgendaRow[], existing: OrderedCategory[]): ImportPlan {
  const lectures = rows.filter((r) => r.kind === "lecture");
  const old = existing.filter((c) => c.kind === "lecture");
  const used = new Set<string>();
  const match = new Map<AgendaRow, OrderedCategory>();
  const who = (c: { speaker?: string; name: string }) => plain(c.speaker ?? c.name);
  for (const r of lectures) {
    const hit = old.find((c) => !used.has(c.id) && who(c) === who(r));
    if (hit) {
      used.add(hit.id);
      match.set(r, hit);
    }
  }
  for (const r of lectures) {
    if (match.has(r)) continue;
    const hit = old.find((c) => !used.has(c.id) && c.start === r.start);
    if (hit) {
      used.add(hit.id);
      match.set(r, hit);
    }
  }
  const keep: ImportPlan["keep"] = [];
  const add: ImportPlan["add"] = [];
  for (const r of lectures) {
    const c = match.get(r);
    const fresh = lectureFrom(r);
    if (!c) {
      add.push({ category: fresh, line: r.line });
      continue;
    }
    // A name given by hand stays; one that was just the speaker follows it.
    const renamed = c.name !== (c.speaker ?? c.title ?? c.start);
    const category: Category = { ...fresh, name: renamed ? c.name : fresh.name, order: c.order };
    const changed = (["name", "speaker", "title", "start", "end"] as const).some((k) => category[k] !== c[k]);
    keep.push({ id: c.id, category, changed, line: r.line });
  }
  return { keep, add, remove: old.filter((c) => !used.has(c.id)) };
}

/** The date most photos were taken on (`YYYY-MM-DD`), for the event's date. */
export function commonDate(times: (string | null | undefined)[]): string | undefined {
  const count = new Map<string, number>();
  for (const t of times) {
    const d = t?.slice(0, 10);
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) count.set(d, (count.get(d) ?? 0) + 1);
  }
  let best: string | undefined;
  for (const [d, n] of count) if (!best || n > count.get(best)!) best = d;
  return best;
}
