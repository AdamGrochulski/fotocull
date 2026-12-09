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
  | { kind: "endBeforeStart"; line: number };

export interface AgendaParse {
  rows: AgendaRow[];
  /** Lines with text that belong to no item (the event's description). */
  unparsed: { line: number; text: string }[];
  warnings: AgendaWarning[];
  /** A day named in the text ("5.12", "5 grudnia 2026"), if any. */
  date?: { day: number; month: number; year?: number };
}

const TIME = String.raw`(\d{1,2})[:.h](\d{2})`;
/** Any dash people put between two times or before a name, or a tilde. */
const DASHES = "-‐‑‒–—―−~";
const HEAD = new RegExp(String.raw`^${TIME}(?:\s*(?:[${DASHES}]|do|to|until)\s*${TIME})?(?![\d]|[.:]\d)`, "i");
const BULLET = /^\s*(?:[-*•·▪◦‣]+|\d{1,2}[.)])\s+/;
/** Between the times and the name: dashes, a colon, a bar, a comma. */
const LEAD = new RegExp(String.raw`^[\s${DASHES}|:,;]+`);
/** Between speaker and title: a dash with spaces around it (so double-barrelled
 * names stay whole), a bar, a tab, or a colon followed by a space. */
const SPLIT = new RegExp(String.raw`\s+[${DASHES}|]\s+|\s*\t\s*|:\s+`);
const BREAK_WORDS =
  /\b(przerwa|przerwa kawowa|break|lunch|obiad|kawa|coffee|catering|poczestunek|pizza|posilek|sniadanie|kolacja|breakfast|dinner|rejestracja|registration)\b/;
/** A room: SK108, SK 107a, A-12, Sala 3, Room 2. */
const ROOM = /^(?:sala|room|aula|s\.)?\s*\p{L}{0,4}[\s-]?\d{1,4}\p{L}?$/iu;
const PARALLEL = /^(rownolegle|parallel|w tym samym czasie)$/;
/** Places that aren't numbered rooms. */
const PLACE = /^(hol|hall|aula|foyer|lobby|atrium|scena|stage|patio|taras|ogrod|dziedziniec|(sala|room) .+)$/;
/** Emoji and the joiners and selectors around them. */
const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}\u{1F3FB}-\u{1F3FF}]/gu;
const NAME_WORD = /^\p{Lu}[\p{L}'’.-]*$/u;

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

function clean(s: string): string {
  return s.replace(EMOJI, "").replace(/\s+/g, " ").trim();
}

/** Without what is in brackets: "Rafał Szulc (Google)" is Rafał Szulc. */
function bare(s: string): string {
  return s.replace(/\s*\([^)]*\)/g, "").trim();
}

/** Looks like people: "Jan Kowalski", "Anna Nowak-Kowalska (Google)",
 * "Bruno Sienkiewicz oraz Jan Grzybowski". Every word capitalised, two to
 * four words a person, nothing a title would have (digits, a colon). */
export function looksLikePeople(s: string): boolean {
  const core = bare(s);
  if (!core || core.length > 90 || /[\d:?!;"„]/.test(core)) return false;
  const people = core.split(/\s*(?:,|&|\+|\s(?:oraz|i|and|x)\s)\s*/u).filter(Boolean);
  return (
    people.length > 0 &&
    people.every((p) => {
      const words = p.split(/\s+/);
      return words.length >= 2 && words.length <= 4 && words.every((w) => NAME_WORD.test(w));
    })
  );
}

const NAME = String.raw`\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+){1,3}`;
/** "by Jan Kowalski", "- prowadzi: Anna Nowak", "speaker: ..." anywhere in a line. */
const BY = new RegExp(
  String.raw`(?:^|\s[${DASHES}]\s|[\s,;(])(?:[Bb]y|[Pp]rowadz\p{L}*|[Pp]oprowadzi|[Ss]peaker|[Pp]relegent\p{L}*)\s*:?\s+(${NAME}(?:\s*(?:,|&|\sand\s|\soraz\s|\si\s)\s*${NAME})*)\)?`,
  "u",
);

/** A speaker named inside the text ("... by Tomasz Porożyński", "Title
 * (Jan Kowalski)"), and the text without it. */
export function hiddenSpeaker(s: string): { speaker?: string; rest: string } {
  const tidy = (t: string) => t.replace(new RegExp(String.raw`[\s${DASHES}:,;]+$`), "").trim();
  const m = BY.exec(s);
  if (m) return { speaker: m[1].trim(), rest: tidy(s.slice(0, m.index) + s.slice(m.index + m[0].length)) };
  const p = /\(([^)]+)\)\s*[.!]?$/.exec(s);
  if (p && looksLikePeople(p[1])) return { speaker: p[1].trim(), rest: tidy(s.slice(0, p.index)) };
  return { rest: s };
}

/** Whether text after a title is its description: a sentence, not a subtitle. */
function describes(tail: string): boolean {
  return tail.trim().split(/\s+/).length >= 5 || /[,.!?]/.test(tail);
}

/** "Hackathon - Apply your new skills in a team..." is Hackathon. */
function headline(s: string): string {
  const m = new RegExp(String.raw`:\s+|\s+[${DASHES}]\s+`).exec(s);
  if (!m) return s;
  const head = s.slice(0, m.index).trim();
  return head.length >= 3 && describes(s.slice(m.index + m[0].length)) ? head : s;
}

/** A line under an item's time that may be its title or speaker: short, not
 * a sentence of its description. */
function detail(s: string): string | undefined {
  const first = clean(s.split(/\s+\|\s+/)[0]);
  if (!first || first.length > 140 || /[.…]$/.test(first)) return undefined;
  return first;
}

const MONTHS: Record<string, number> = {
  stycznia: 1, lutego: 2, marca: 3, kwietnia: 4, maja: 5, czerwca: 6, lipca: 7, sierpnia: 8,
  wrzesnia: 9, pazdziernika: 10, listopada: 11, grudnia: 12,
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8,
  september: 9, october: 10, november: 11, december: 12,
};

/** The first day the text names: 2026-12-05, 5.12(.2026), 5 grudnia (2026),
 * December 5 (2026). Times (10.30, 10:00-11:00) don't count. */
export function findDate(text: string): AgendaParse["date"] {
  const t = plain(text);
  const ok = (day: number, month: number) => day >= 1 && day <= 31 && month >= 1 && month <= 12;
  let m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(t);
  if (m && ok(+m[3], +m[2])) return { day: +m[3], month: +m[2], year: +m[1] };
  for (const d of t.matchAll(/(?<![\d.:-])(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?(?![\d:]|\s*[-–—]\s*\d)/g)) {
    if (ok(+d[1], +d[2])) return { day: +d[1], month: +d[2], year: d[3] ? +d[3] : undefined };
  }
  const names = Object.keys(MONTHS).join("|");
  m = new RegExp(String.raw`\b(\d{1,2})\s+(${names})(?:\s+(\d{4}))?`).exec(t);
  if (m && ok(+m[1], MONTHS[m[2]])) return { day: +m[1], month: MONTHS[m[2]], year: m[3] ? +m[3] : undefined };
  m = new RegExp(String.raw`\b(${names})\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?`).exec(t);
  if (m && ok(+m[2], MONTHS[m[1]])) return { day: +m[2], month: MONTHS[m[1]], year: m[3] ? +m[3] : undefined };
  return undefined;
}

/** Without rooms (SK108, Hol) and "parallel": they say nothing about photos. */
function rooms(parts: string[]): string[] {
  return parts
    .map((p) => p.trim())
    .filter((p) => p && !ROOM.test(p) && !PARALLEL.test(plain(p)) && !PLACE.test(plain(p)));
}

/**
 * Read an agenda from any text: a list like `10:00-10:45 Jan Kowalski - Title`
 * or an event's whole description from its website. An item starts on a line
 * that starts with a time (any dash or "do"/"to" between two times, `10.00`
 * as well as `10:00`); the lines right under it may hold its title and its
 * speaker, the rest of the text is left out. Rooms (SK108), "parallel" and
 * emoji are dropped, and who is the speaker is told by the names.
 */
export function parseAgenda(text: string): AgendaParse {
  const rows: AgendaRow[] = [];
  const unparsed: { line: number; text: string }[] = [];
  /** The item whose detail lines come next (until a blank line). */
  let open: AgendaRow | undefined;
  let details = 0;

  text.split(/\r?\n/).forEach((raw, k) => {
    const line = k + 1;
    const body = raw.replace(BULLET, "").trim();
    if (!body) {
      open = undefined;
      return;
    }
    const m = HEAD.exec(body);
    const start = m && hhmm(m[1], m[2]);
    if (!m || !start) {
      const d = open && details < 2 ? detail(body) : undefined;
      if (open && d) {
        details++;
        const h = hiddenSpeaker(d);
        if (!open.speaker && looksLikePeople(d)) open.speaker = bare(d);
        else if (!open.speaker && h.speaker) {
          open.speaker = bare(h.speaker);
          if (!open.title && h.rest) open.title = h.rest;
        } else if (!open.title) open.title = d;
        open.name = open.speaker ?? open.title ?? open.start;
        if (open.kind === "break" && open.speaker) open.kind = "lecture";
      } else {
        // Anything else under an item (its description) ends it.
        if (open && raw.trim()) details = 2;
        if (!open) unparsed.push({ line, text: raw.trim() });
      }
      return;
    }
    const end = m[3] !== undefined ? hhmm(m[3], m[4]) : undefined;
    const rest = clean(body.slice(m[0].length).replace(LEAD, ""));
    // Who speaks: named in the text ("by ..."), else told by the names; with
    // none or two names, the first part is the speaker as in "Jan Kowalski -
    // Title", unless the second is a description.
    let speaker: string | undefined;
    let title: string | undefined;
    const hidden = hiddenSpeaker(rest);
    if (hidden.speaker) {
      speaker = bare(hidden.speaker);
      const parts = rooms(hidden.rest.split(/\s*\|\s*/));
      title = parts.length ? headline(parts.join(" | ")) : undefined;
    } else {
      let parts: string[];
      if (rest.includes("|")) {
        parts = rest.split(/\s*\|\s*/);
      } else {
        const cut = SPLIT.exec(rest);
        parts = cut ? [rest.slice(0, cut.index), rest.slice(cut.index + cut[0].length)] : [rest];
      }
      parts = rooms(parts);
      const person = parts.filter(looksLikePeople);
      if (parts.length === 1) {
        if (person.length) speaker = bare(parts[0]);
        else title = headline(parts[0]);
      } else if (person.length === 1) {
        speaker = bare(person[0]);
        title = headline(parts.find((p) => p !== person[0])!);
      } else if (parts.length > 1 && describes(parts[1])) {
        title = parts[0];
      } else if (parts.length > 1) {
        speaker = bare(parts[0]);
        title = parts[1];
      }
    }
    const kind: RowKind = !speaker && BREAK_WORDS.test(plain(rest)) ? "break" : "lecture";
    open = { line, start, end, speaker, title, name: speaker ?? title ?? start, kind };
    details = 0;
    rows.push(open);
  });

  // Open-ended items run until the next one starts; the last one an hour.
  const warnings: AgendaWarning[] = [];
  rows.forEach((r, i) => {
    if (r.end) return;
    const next = rows.slice(i + 1).find((n) => minutes(n.start) > minutes(r.start));
    const until = next ? minutes(next.start) : Math.min(minutes(r.start) + 60, 23 * 60 + 59);
    r.end = `${String(Math.floor(until / 60)).padStart(2, "0")}:${String(until % 60).padStart(2, "0")}`;
    r.endGuessed = true;
  });
  // A speaker with several talks: each talk goes by its title.
  const talks = new Map<string, number>();
  for (const r of rows) if (r.kind === "lecture" && r.speaker) talks.set(plain(r.speaker), (talks.get(plain(r.speaker)) ?? 0) + 1);
  for (const r of rows) if (r.speaker && r.title && (talks.get(plain(r.speaker)) ?? 0) > 1) r.name = r.title;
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
  return { rows, unparsed, warnings, date: findDate(unparsed.map((u) => u.text).join("\n")) };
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
    const renamed = c.name !== c.speaker && c.name !== c.title && c.name !== c.start;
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
