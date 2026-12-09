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
  /** The end was taken from the next item's start (or an hour for the last). */
  endGuessed?: boolean;
  speaker?: string;
  title?: string;
  /** Speaker, else title: the category's name. */
  name: string;
  kind: RowKind;
  /** Which of the agenda's days (index into `days`), when it names any. */
  day?: number;
  /** `YYYY-MM-DD`, set by the caller when the agenda has several days. */
  date?: string;
}

export type AgendaWarning =
  | { kind: "overlap"; line: number; other: number }
  | { kind: "endBeforeStart"; line: number };

/** A day named in the text; the year when it says it. */
export interface AgendaDate {
  day: number;
  month: number;
  year?: number;
}

export interface AgendaParse {
  rows: AgendaRow[];
  /** Lines with text that belong to no item (the event's description). */
  unparsed: { line: number; text: string }[];
  warnings: AgendaWarning[];
  /** The (first) day of the event named in the text ("5.12", "5 grudnia 2026"). */
  date?: AgendaDate;
  /** Day headings the items are under, in order ("Sobota 5.12", "Dzień 2":
   * no date). More than one: an agenda of several days. */
  days: (AgendaDate | undefined)[];
}

/** Any dash people put between two times or before a name, or a tilde. */
const DASHES = "-‐‑‒–—―−~";
const AM_PM = String.raw`\s*([ap])\.?\s?m\b\.?`;
/** `10:00`, `10.00`, `10h00`, `9:30 AM`, `2pm`. */
const CLOCK = new RegExp(String.raw`^(\d{1,2})(?:[:.h](\d{2})(?:${AM_PM})?|${AM_PM})`, "i");
/** Words before the first time: "od 10:00", "godz. 10:00", "from 10am". */
const BEFORE_TIME = /^(?:(?:od|o|około|okolo|from|at|start)\s+|(?:godz|g|ok|ca)\.\s*|godz\s+)/i;
/** Between two times. */
const RANGE = new RegExp(String.raw`^(?:\s*(?:[${DASHES}]|do|to|until|till)\s*|\s*\t\s*|\s+)`, "i");
const BULLET = /^\s*(?:[-*•·▪◦‣>]+|\d{1,2}[.)])\s+/;
/** Between the times and the text: dashes, a colon, a bar, a comma. */
const LEAD = new RegExp(String.raw`^[\s${DASHES}|:,;]+`);
/** Between speaker and title: a tab, a bar, a dash with spaces around it (so
 * double-barrelled names stay whole). */
const SEGMENT = new RegExp(String.raw`\s*\t\s*|\s*\|\s*|\s+[${DASHES}]\s+`);
const BREAK_WORDS =
  /\b(przerwa|przerwa kawowa|break|lunch|obiad|kawa|coffee|catering|poczestunek|pizza|posilek|sniadanie|kolacja|breakfast|dinner|rejestracja|registration|check-in|networking|doors open)\b/;
/** A room: SK108, SK107a, A-12, 205, Sala 3, Room B, Track 2 (not "AI 101"). */
const ROOM = /^\p{Lu}{0,3}-?\d{2,4}\p{L}?$/u;
const NAMED_ROOM = /^(?:sala|room|aula|s\.|track|sciezka|stage|scena)\s*[\p{L}\d-]{1,6}$/u;
const PARALLEL = /^(rownolegle|parallel|w tym samym czasie)$/;
/** Places that aren't numbered rooms. */
const PLACE = /^(hol|hall|aula|foyer|lobby|atrium|scena|stage|patio|taras|ogrod|dziedziniec|online|(sala|room) .+)$/;
/** Notes on a talk that aren't its title: length, language. */
const NOTE =
  /^\(?(?:\d{1,3}\s*(?:min|mins|minut|minutes|h|godz)\.?|en|pl|eng|english|polish|po angielsku|po polsku|in english|in polish|(?:prelekcja|talk|wyklad) (?:po angielsku|po polsku|in english|in polish)|stacjonarnie|hybrid|hybrydowo)\)?$/;
/** Emoji and the joiners and selectors around them. */
const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}\u{1F3FB}-\u{1F3FF}]/gu;
const QUOTES = /^["'„“”«»‚‘’]+|["'„“”«»‚‘’]+$/g;

const DAY_MS = 24 * 60;

function minutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

function hhmm(total: number): string {
  const t = ((total % DAY_MS) + DAY_MS) % DAY_MS;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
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

function clean(s: string): string {
  return s.replace(EMOJI, "").replace(/\s+/g, " ").trim();
}

/** Without what is in brackets: "Rafał Szulc (Google)" is Rafał Szulc. */
function bare(s: string): string {
  return s.replace(/\s*[([][^)\]]*[)\]]/g, "").trim();
}

interface Clock {
  min: number;
  /** "a" or "p" when the time says AM or PM. */
  ap?: string;
  len: number;
}

function clockAt(s: string): Clock | undefined {
  const m = CLOCK.exec(s);
  if (!m) return undefined;
  const ap = (m[3] ?? m[4])?.toLowerCase();
  let h = Number(m[1]);
  const min = m[2] === undefined ? 0 : Number(m[2]);
  if (min > 59) return undefined;
  if (ap) {
    if (h < 1 || h > 12) return undefined;
    h = (h % 12) + (ap === "p" ? 12 : 0);
  } else if (h > 24 || (h === 24 && min > 0)) {
    return undefined;
  }
  return { min: h * 60 + min, ap, len: m[0].length };
}

/** With the other time's AM/PM: "1:00 - 2:00 PM" is 13:00-14:00, "11:00 -
 * 1:00 PM" 11:00-13:00. */
function meridiem(c: Clock, other: Clock, isStart: boolean): number {
  if (c.ap || !other.ap) return c.min;
  const h = Math.floor(c.min / 60);
  if (h < 1 || h > 12) return c.min;
  const pm = ((h % 12) + 12) * 60 + (c.min % 60);
  const am = (h % 12) * 60 + (c.min % 60);
  const want = other.ap === "p" ? pm : am;
  if (isStart) return want <= other.min ? want : am;
  return want >= other.min ? want : pm;
}

/** The times a line starts with: `10:00`, `10.00-10.45`, `od 9 am do 10 am`,
 * `11:00\t11:45`. Not a date (`5.12.2026`) nor a number. */
function leadTimes(body: string): { start: number; end?: number; ap: boolean; len: number } | undefined {
  const pre = BEFORE_TIME.exec(body)?.[0].length ?? 0;
  const a = clockAt(body.slice(pre));
  if (!a) return undefined;
  const notTime = (rest: string) => /^(?:\d|[.:/-]\d)/.test(rest);
  let at = pre + a.len;
  const sep = RANGE.exec(body.slice(at));
  if (sep) {
    const b = clockAt(body.slice(at + sep[0].length));
    const after = at + sep[0].length + (b?.len ?? 0);
    if (b && !notTime(body.slice(after))) {
      return { start: meridiem(a, b, true), end: meridiem(b, a, false), ap: !!(a.ap || b.ap), len: after };
    }
  }
  if (notTime(body.slice(at))) return undefined;
  return { start: a.min, ap: !!a.ap, len: at };
}

const HONORIFIC = /^(?:dr|dra|prof|mgr|inz|hab|lek|med|phd|ph\.d|mr|mrs|ms)\.?$/;
const PARTICLES = new Set(["van", "von", "der", "den", "de", "la", "le", "da", "di", "du", "del", "della", "dos", "das", "bin", "al", "el", "ten", "ter", "y"]);
const NAME_WORD = /^\p{Lu}[\p{L}'’.-]*$/u;
/** First names, to tell "Ola Lis" from "Closing Remarks". */
const FIRST_NAMES = new Set(
  `adam adrian albert aleksander aleksandra alan alicja amelia andrzej ania aniela anna antoni antonina arkadiusz artur asia
  barbara bartek bartlomiej bartosz basia beata bogdan bogumil boleslaw bozena bruno celina cezary czeslaw damian daniel
  danuta dariusz dawid dominik dominika dorota edward edyta elzbieta emil emilia eryk ernest eugeniusz ewa ewelina fabian
  filip franciszek fryderyk gabriel gabriela gosia grazyna grzegorz halina hanna helena henryk hubert igor ignacy ilona
  irena ireneusz iwona izabela jacek jadwiga jakub jan janina janusz jaroslaw jerzy joachim joanna jolanta jozef julia
  julian juliusz justyna kacper kamil kamila karol karolina kasia katarzyna kazimierz kinga klaudia konrad kornel kornelia
  krystian krystyna krzysztof krzys kuba laura lena leon leszek lidia lucja lucjan ludwik lukasz maciej magda magdalena
  maja maksymilian malgorzata marcel marcin marek maria marian marianna mariusz marta martyna marzena mateusz michal
  michalina mieczyslaw mikolaj milena milosz miroslaw monika natalia natan nikodem nikola nina norbert ola oliwer oliwia
  oskar patrycja patryk paula paulina pawel piotr przemyslaw radoslaw rafal remigiusz renata robert roksana roman
  ryszard sandra sebastian seweryn slawomir stanislaw stanislawa stefan sylwester sylwia szymon tadeusz teresa tomasz
  tomek tymon tymoteusz urszula wanda weronika wiktor wiktoria witold wladyslaw wojciech wojtek zbigniew zdzislaw zenon
  zofia zuzanna zygmunt aaron alex alexander alexandra alice amanda amy andrew andy angela ann anthony ben benjamin brian
  bruce carl carlos caroline charles charlotte chris christian christopher claire dan david diana diego emily emma eric
  ethan frank gary george grace hannah harry henry ian isabella jack jacob james jane jason jennifer jessica jim joe john
  jonathan jordan jose joseph joshua juan kate kevin lisa lucas luis luke mark martin mary matt matthew max michael
  michelle mike nathan nick nicole noah oliver olivia pablo paul peter rachel richard ryan sam samuel sarah sean simon
  sophia sophie stephen steve steven thomas tim tom tyler victoria william zoe marco luca giovanni francesco pierre
  jean hans klaus lars sven erik olga ivan dmitri sergey elena tatiana yuki hiroshi raj priya amit ahmed mohammed ali
  fatima omar oleksandr olena andrii taras yulia nadia`.split(/\s+/),
);
/** Words of titles that are no names, though capitalised in English. */
const TITLE_WORDS = new Set(
  `the of and for with to in on at by from a an is are how why what your you our my we it its intro introduction
  keynote opening closing remarks welcome workshop workshops panel discussion session talk talks lightning coffee lunch
  break breakfast dinner networking registration party after ceremony awards announcement results demo demos hackathon
  kickoff summary future cloud data ai ml machine learning deep web mobile app apps design development developer
  developers security testing google microsoft amazon aws azure meta apple open source building build using getting
  started beyond scale systems system agents agent part round table fireside chat live coding everything nothing
  something q&a otwarcie zamkniecie powitanie przerwa rejestracja warsztaty prelekcja dyskusja podsumowanie zakonczenie
  losowanie nagrody konkurs wstep`.split(/\s+/),
);
const SURNAME = /(?:ski|ska|cki|cka|dzki|dzka|wicz|czyk|szyk)$/;

/**
 * How much `s` looks like people: 0 not at all, 1 by its shape (two to four
 * capitalised words), more with a known first name, a Polish surname or
 * "dr". "Sarah Johnson, Google", "prof. Ewa Zając i mgr Piotr Lis".
 */
export function personScore(s: string): { score: number; name: string } {
  const none = { score: 0, name: "" };
  const core = bare(clean(s)).replace(QUOTES, "");
  if (!core || core.length > 100 || /[\d:?!;"„“”]/.test(core)) return none;
  const chunks: { text: string; sep: string }[] = [];
  const re = /\s*(,|&|\+|\s(?:oraz|i|and|x)\s)\s*/giu;
  let from = 0;
  let sep = "";
  for (const m of core.matchAll(re)) {
    chunks.push({ text: core.slice(from, m.index), sep });
    sep = m[0];
    from = m.index! + m[0].length;
  }
  chunks.push({ text: core.slice(from), sep });
  let score = 1;
  const kept: string[] = [];
  for (const [i, c] of chunks.entries()) {
    const words = c.text.split(/\s+/).filter(Boolean);
    const titled = words.filter((w) => HONORIFIC.test(plain(w)));
    const name = words.filter((w) => !HONORIFIC.test(plain(w)));
    const ok =
      name.length >= (titled.length ? 1 : 2) &&
      name.length <= 4 &&
      name.every((w, k) => (k > 0 && PARTICLES.has(w)) || (NAME_WORD.test(w) && !TITLE_WORDS.has(plain(w))));
    if (!ok) {
      // "Sarah Johnson, Google": who they are with, after a comma.
      if (i === chunks.length - 1 && i > 0 && c.sep.trim() === "," && kept.length) break;
      return none;
    }
    if (FIRST_NAMES.has(plain(name[0]))) score = Math.max(score, 3);
    if (SURNAME.test(plain(name[name.length - 1])) || titled.length) score = Math.max(score, 2) + (score >= 3 ? 1 : 0);
    kept.push((i > 0 ? c.sep.replace(/^\s*,\s*$/, ", ") : "") + c.text.trim());
  }
  return { score, name: kept.join("").replace(/\s+/g, " ").trim() };
}

/** Looks like people: "Jan Kowalski", "Anna Nowak-Kowalska (Google)",
 * "Bruno Sienkiewicz oraz Jan Grzybowski". */
export function looksLikePeople(s: string): boolean {
  return personScore(s).score > 0;
}

const NAME = String.raw`(?:(?:dr|prof|mgr|inż|hab)\.?\s+)*\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+){1,3}`;
/** "by Jan Kowalski", "- prowadzi: Anna Nowak", "Prelegent: ...", "with ..." anywhere. */
const BY = new RegExp(
  String.raw`(^|\s[${DASHES}]\s|[,;(]\s*|\s)(by|with|prowadzi|prowadzą|prowadzący|prowadząca|prowadzacy|prowadzaca|poprowadzi|poprowadzą|speakers?|prelegent|prelegentka|prelegenci|host|hosted by|mówca|mówczyni|mowca)\s*:?\s+(${NAME}(?:\s*(?:,|&|\sand\s|\soraz\s|\si\s)\s*${NAME})*)(\s*\([^)]*\))?\)?`,
  "giu",
);

/** A speaker named inside the text ("... by Tomasz Porożyński", "Title
 * (Jan Kowalski)", "Prowadzi: Anna Nowak"), and the text without it. */
export function hiddenSpeaker(s: string): { speaker?: string; rest: string } {
  const tidy = (t: string) => t.replace(new RegExp(String.raw`[\s${DASHES}:,;]+$`), "").trim();
  for (const m of s.matchAll(BY)) {
    const who = personScore(m[3]);
    const word = m[2].toLowerCase();
    // "by"/"with" are words of titles too: "Learning by Doing Things".
    const weak = word === "by" || word === "with";
    const marked = /[,;(]|[^\s]/.test(m[1]) || m[1] === "";
    if (who.score === 0 || (weak && who.score < 2 && !marked) || (word === "with" && who.score < 3)) continue;
    return { speaker: who.name, rest: tidy(s.slice(0, m.index) + s.slice(m.index! + m[0].length)) };
  }
  const p = /\(([^)]+)\)\s*[.!]?$/.exec(s);
  if (p && p.index > 0 && personScore(p[1]).score >= 2) return { speaker: personScore(p[1]).name, rest: tidy(s.slice(0, p.index)) };
  return { rest: s };
}

const COL_SPEAKER = /^(prelegent|prelegentka|prelegenci|speaker|speakers|prowadzacy|prowadzaca|prowadzacy\/a|mowca|osoba|osoby|kto|who|presenter|host)$/;
const COL_TITLE = /^(temat|tytul|title|topic|session|sesja|prelekcja|wyklad|talk|nazwa|punkt|co|what|agenda|program|opis)$/;
const COL_TIME = /^(godzina|godziny|godz|czas|time|hour|hours|od|do|start|koniec|end|kiedy|when|from|to)$/;
const COL_OTHER = /^(sala|room|miejsce|gdzie|where|uwagi|notes|jezyk|language|track|sciezka|typ|type|poziom|level)$/;
const CELLS = /\s*\t\s*|\s*\|\s*/;

/** A table's header ("Godzina | Prelegent | Temat"): where the speaker and
 * the title are among the columns after the time. */
function tableHeader(body: string): { speaker?: number; title?: number; count: number } | undefined {
  const cells = body.split(CELLS).map((c) => plain(c).replace(/[^\p{L}/]+/gu, ""));
  if (cells.length < 2) return undefined;
  const rest = cells.filter((c) => !COL_TIME.test(c));
  if (rest.length === cells.length || rest.some((c) => !COL_SPEAKER.test(c) && !COL_TITLE.test(c) && !COL_OTHER.test(c))) {
    return undefined;
  }
  const speaker = rest.findIndex((c) => COL_SPEAKER.test(c));
  const title = rest.findIndex((c) => COL_TITLE.test(c));
  if (speaker < 0 && title < 0) return undefined;
  return { speaker: speaker < 0 ? undefined : speaker, title: title < 0 ? undefined : title, count: rest.length };
}

/** Words a talk's description starts with. */
const DESCRIPTION_START =
  /^(get|explore|learn|discover|join|dive|apply|celebrate|meet|see|find|understand|hear|gain|bring|take|enjoy|come|let's|lets|we'll|you'll|we|you|in this|this|during|poznaj\p{L}*|dowiesz|dowiedz|zobacz\p{L}*|odkryj|naucz|sprawdz|posluchaj|dolacz|przekonaj|podczas|w trakcie|na tym|w tej|w tym|ta prelekcja|ten warsztat|opowiem|pokaze|pokazemy|porozmawiamy)\b/u;

/** Whether text after a title is its description: a sentence, not a subtitle
 * ("SRE for AI: How Google Keeps AI Systems Reliable" keeps its subtitle). */
function describes(tail: string): boolean {
  const t = tail.trim();
  const words = t.split(/\s+/).length;
  return (
    /[.!…]\s|[.!…]$/.test(t) ||
    (/,\s/.test(t) && words >= 5) ||
    DESCRIPTION_START.test(plain(t)) ||
    words >= 12
  );
}

/** "Google Cloud Intro: Get acquainted with the basics" is Google Cloud Intro. */
function headline(s: string): string {
  const m = /:\s+/.exec(s);
  if (!m) return s;
  const head = s.slice(0, m.index).trim();
  return head.length >= 3 && describes(s.slice(m.index + m[0].length)) ? head : s;
}

/** A title without quotes around it, a length or a language in brackets. */
function tidyTitle(s: string): string {
  let t = s
    .replace(/\s*[([](?:\d{1,3}\s*(?:min|mins|minut|minutes|h)\.?|en|pl|eng)[)\]]/gi, "")
    .replace(/[\s:,;]+$/, "")
    .trim();
  if (/^["'„“«‚‘].*["'”“»’‘]$/.test(t)) t = t.slice(1, -1).trim();
  return t;
}

/** Parts of a line: split at tabs, bars and spaced dashes, without rooms,
 * "parallel" and notes. "Jan Kowalski: Tytuł" and "Jan Kowalski „Tytuł”"
 * are two parts. */
function segments(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.replace(LEAD, "").split(SEGMENT)) {
    const s = clean(raw);
    if (!s) continue;
    const p = plain(s);
    if (ROOM.test(s) || NAMED_ROOM.test(p) || PARALLEL.test(p) || PLACE.test(p) || NOTE.test(p)) continue;
    const colon = /^(.{3,60}?):\s+(.+)$/.exec(s);
    if (colon && personScore(colon[1]).score >= 2) {
      out.push(colon[1], colon[2]);
      continue;
    }
    const quoted = /^([^„“"«]+?)\s*[„“"«](.+?)[”"»“]\s*$/.exec(s);
    if (quoted && personScore(quoted[1]).score > 0) {
      out.push(quoted[1], quoted[2]);
      continue;
    }
    out.push(s);
  }
  return out;
}

/** An item's text so far: the parts of its time line and of the lines under it. */
interface Item {
  row: AgendaRow;
  lines: string[][];
  hidden?: string;
}

/** Who speaks and what about, from all the item's parts: a speaker named in
 * the text, else the part most like a name (a name alone needs to be a
 * clear one); the title is the first line's other parts. */
function resolve(item: Item) {
  const { row } = item;
  let speaker = item.hidden;
  const lines = item.lines.map((parts) => parts.slice());
  if (!speaker) {
    const all = lines.flatMap((parts, li) => parts.map((text, pi) => ({ li, pi, ...personScore(text) })));
    let best: (typeof all)[number] | undefined;
    for (const p of all) if (p.score > 0 && (!best || p.score > best.score)) best = p;
    if (best && best.score >= (all.length > 1 ? 1 : 2)) {
      speaker = best.name;
      lines[best.li].splice(best.pi, 1);
    }
  }
  let title: string | undefined;
  for (const parts of lines) {
    if (!parts.length) continue;
    const first = headline(parts[0]);
    const kept = [first, ...parts.slice(1).filter((m) => !describes(m))].map(tidyTitle).filter(Boolean);
    const t = kept.join(" - ");
    // Under a speaker, a description alone is no title.
    if (!t || (speaker && describes(first) && first.length > 30)) continue;
    title = t;
    break;
  }
  row.speaker = speaker;
  row.title = title;
  row.name = speaker ?? title ?? row.start;
  row.kind = !speaker && title && BREAK_WORDS.test(plain(title)) ? "break" : "lecture";
}

/** A line under an item's time that may be its title or speaker: short, not
 * a sentence of its description. */
function detail(s: string): string | undefined {
  const t = clean(s);
  if (!t || t.length > 140 || /[.…]$/.test(t) || DESCRIPTION_START.test(plain(t))) return undefined;
  return t;
}

const MONTHS: Record<string, number> = {
  stycznia: 1, lutego: 2, marca: 3, kwietnia: 4, maja: 5, czerwca: 6, lipca: 7, sierpnia: 8,
  wrzesnia: 9, pazdziernika: 10, listopada: 11, grudnia: 12,
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8,
  september: 9, october: 10, november: 11, december: 12,
};

/** The first day the text names: 2026-12-05, 5.12(.2026), 5 grudnia (2026),
 * December 5 (2026). Times (10.30, 10:00-11:00) don't count. */
export function findDate(text: string): AgendaDate | undefined {
  const t = plain(text);
  const ok = (day: number, month: number) => day >= 1 && day <= 31 && month >= 1 && month <= 12;
  let m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(t);
  if (m && ok(+m[3], +m[2])) return { day: +m[3], month: +m[2], year: +m[1] };
  for (const d of t.matchAll(/(?<![\d.:-])(\d{1,2})[./](\d{1,2})(?:[./](\d{4}))?(?![\d:]|\s*[-–—]\s*\d)/g)) {
    if (ok(+d[1], +d[2])) return { day: +d[1], month: +d[2], year: d[3] ? +d[3] : undefined };
  }
  const names = Object.keys(MONTHS).join("|");
  m = new RegExp(String.raw`(?<![\d:.])(\d{1,2})\.?\s+(${names})\b(?:\s+(\d{4}))?`).exec(t);
  if (m && ok(+m[1], MONTHS[m[2]])) return { day: +m[1], month: MONTHS[m[2]], year: m[3] ? +m[3] : undefined };
  m = new RegExp(String.raw`\b(${names})\s+(\d{1,2})(?:st|nd|rd|th)?\b(?![:.]\d)(?:,?\s+(\d{4}))?`).exec(t);
  if (m && ok(+m[2], MONTHS[m[1]])) return { day: +m[2], month: MONTHS[m[1]], year: m[3] ? +m[3] : undefined };
  return undefined;
}

const DAY_WORDS =
  /^(poniedzialek|poniedzialku|wtorek|wtorku|sroda|srode|srody|czwartek|czwartku|piatek|piatku|sobota|sobote|soboty|niedziela|niedziele|niedzieli|monday|tuesday|wednesday|thursday|friday|saturday|sunday|pon|wt|sr|czw|pt|sob|nd|niedz|mon|tue|wed|thu|fri|sat|sun)$/;
const HEADING_WORDS = /^(dzien|day|program|agenda|plan|schedule|harmonogram|na|w|we|on|the|of|r|rok|roku)$/;

/** A line that names the day the items below it are on: "Sobota, 5 grudnia
 * 2026", "Niedziela 6.12", "Day 2", "Dzień 1 - warsztaty". */
function dayHeading(body: string): { date?: AgendaDate } | undefined {
  if (body.length > 60) return undefined;
  const p = plain(body);
  const numbered = /^(?:dzien|day)\s*#?\d{1,2}\b/.test(p);
  const date = findDate(body);
  if (!numbered && !date) return undefined;
  const words = p.split(/[^\p{L}\d]+/u).filter(Boolean);
  const named = words.some((w) => DAY_WORDS.test(w) || w in MONTHS || /^\d{4}$/.test(w) || /^(dzien|day)$/.test(w));
  const other = words.filter((w) => !/^\d+$/.test(w) && !DAY_WORDS.test(w) && !HEADING_WORDS.test(w) && !(w in MONTHS));
  if (other.length > 1 || (other.length === 1 && !named)) return undefined;
  return { date };
}

/**
 * Read an agenda from any text: a list like `10:00-10:45 Jan Kowalski - Title`,
 * a table copied from a document, or an event's whole description from its
 * website. An item starts on a line that starts with a time (`10:00`, `10.00`,
 * `9 AM`; a range with any dash, "do", "to" or a tab); the lines right under
 * it may hold its title and its speaker, the rest of the text is left out.
 * Rooms, "parallel", lengths and emoji are dropped, who speaks is told by the
 * names, and day headings ("Sobota 5.12", "Day 2") split it into days.
 */
export function parseAgenda(text: string): AgendaParse {
  const rows: AgendaRow[] = [];
  const unparsed: { line: number; text: string }[] = [];
  const days: (AgendaDate | undefined)[] = [];
  /** Items with their parts, for rows. */
  const items: Item[] = [];
  /** The item whose detail lines come next (until a blank line). */
  let open: Item | undefined;
  let details = 0;
  /** Lines right above, for an item with only its time ("Title", "10:00"). */
  let above: string[] = [];
  const amPm = new Set<AgendaRow>();
  let columns: ReturnType<typeof tableHeader>;

  /** Ends the open item; one with only its time takes the lines above it. */
  const finish = () => {
    if (open && open.lines.every((l) => l.length === 0) && !open.hidden && above.length) {
      open.lines.push(...above.slice(-2).map(segments));
      resolve(open);
    }
    open = undefined;
  };

  text.split(/\r?\n/).forEach((raw, k) => {
    const line = k + 1;
    const body = raw
      .replace(EMOJI, " ")
      .replace(BULLET, "")
      .replace(/[*`]+/g, "")
      .replace(/^\s*#+\s*/, "")
      .replace(/^\s*\|\s*|\s*\|\s*$/g, "")
      .trim();
    if (!body) {
      finish();
      above = [];
      return;
    }
    const time0 = leadTimes(body);
    const heading = time0?.end === undefined ? dayHeading(body) : undefined;
    if (heading) {
      finish();
      above = [];
      const prev = days[days.length - 1];
      const date = heading.date && { ...heading.date, year: heading.date.year ?? prev?.year };
      const same = date && prev && prev.day === date.day && prev.month === date.month;
      if (!same) days.push(date);
      unparsed.push({ line, text: raw.trim() });
      return;
    }
    const time = time0;
    if (!time) {
      const d = open && details < 2 && (!open.row.speaker || !open.row.title) ? detail(body) : undefined;
      if (open && d) {
        details++;
        const h = hiddenSpeaker(d);
        if (h.speaker && !open.hidden) open.hidden = h.speaker;
        open.lines.push(segments(h.speaker ? h.rest : d));
        resolve(open);
      } else {
        // Anything else under an item (its description) ends it.
        if (open) details = 2;
        else {
          columns = tableHeader(body) ?? columns;
          unparsed.push({ line, text: raw.trim() });
          if (detail(body) && !leadTimes(body)) above.push(body);
        }
      }
      return;
    }
    if (open) {
      finish();
      above = [];
    }
    const rest = body.slice(time.len);
    const row: AgendaRow = {
      line,
      start: hhmm(time.start),
      end: time.end === undefined ? undefined : hhmm(time.end),
      name: "",
      kind: "lecture",
      day: days.length ? days.length - 1 : undefined,
    };
    if (time.ap) amPm.add(row);
    const segs = segments(rest);
    const found = segs.map(hiddenSpeaker).find((h) => h.speaker);
    open = {
      row,
      lines: [found ? segments(segs.map((s) => hiddenSpeaker(s).rest).join(" - ")) : segs],
      hidden: found?.speaker,
    };
    // A table with a header says which column is which.
    const cells = rest.replace(LEAD, "").split(CELLS);
    if (columns && cells.length === columns.count) {
      const at = (i?: number) => (i === undefined ? "" : clean(cells[i] ?? ""));
      const who = at(columns.speaker);
      const what = at(columns.title);
      open.hidden = who ? personScore(who).name || bare(who) : undefined;
      open.lines = [what ? [what] : []];
    }
    resolve(open);
    details = 0;
    items.push(open);
    rows.push(row);
    if (segs.length) above = [];
  });
  finish();

  // In an agenda with AM/PM, a time without it before 8 is in the afternoon.
  if (amPm.size) {
    for (const r of rows) {
      if (amPm.has(r) || minutes(r.start) >= 8 * 60 || minutes(r.start) < 60) continue;
      r.start = hhmm(minutes(r.start) + 12 * 60);
      if (r.end && minutes(r.end) < 12 * 60) r.end = hhmm(minutes(r.end) + 12 * 60);
    }
  }
  // Items before the first day heading are on the first day.
  if (days.length) for (const r of rows) r.day ??= 0;

  // Open-ended items run until the next one that day starts; the last one an hour.
  rows.forEach((r, i) => {
    if (r.end) return;
    const next = rows.slice(i + 1).find((n) => n.day === r.day && minutes(n.start) > minutes(r.start));
    r.end = next ? next.start : hhmm(Math.min(minutes(r.start) + 60, DAY_MS - 1));
    r.endGuessed = true;
  });
  // A speaker with several talks: each talk goes by its title.
  const talks = new Map<string, number>();
  for (const r of rows) if (r.kind === "lecture" && r.speaker) talks.set(plain(r.speaker), (talks.get(plain(r.speaker)) ?? 0) + 1);
  for (const r of rows) if (r.speaker && r.title && (talks.get(plain(r.speaker)) ?? 0) > 1) r.name = r.title;

  const warnings: AgendaWarning[] = [];
  for (const r of rows) {
    if (r.end && minutes(r.end) <= minutes(r.start)) warnings.push({ kind: "endBeforeStart", line: r.line });
  }
  const lectures = rows.filter((r) => r.kind === "lecture" && r.end);
  lectures.forEach((a, i) => {
    for (const b of lectures.slice(i + 1)) {
      if (a.day !== b.day) continue;
      if (minutes(a.start) < minutes(b.end!) && minutes(b.start) < minutes(a.end!)) {
        warnings.push({ kind: "overlap", line: b.line, other: a.line });
      }
    }
  });
  const date = days.find(Boolean) ?? findDate(unparsed.map((u) => u.text).join("\n"));
  return { rows, unparsed, warnings, date, days };
}

/** The date of each day of the agenda (`YYYY-MM-DD`): named ones as named
 * (the year from the first day), the others the day after the one before. */
export function agendaDates(days: AgendaParse["days"], first: string): string[] {
  const out: string[] = [];
  const year = Number(first.slice(0, 4));
  days.forEach((d, i) => {
    if (i === 0) out.push(first);
    else if (d) out.push(`${d.year ?? year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`);
    else {
      const prev = new Date(`${out[i - 1]}T12:00:00`);
      prev.setDate(prev.getDate() + 1);
      out.push(`${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}-${String(prev.getDate()).padStart(2, "0")}`);
    }
  });
  return out;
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
    ...(row.date ? { date: row.date } : {}),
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
  const sameDay = (c: { date?: string }, r: AgendaRow) => !c.date || !r.date || c.date === r.date;
  for (const r of lectures) {
    const hit = old.find((c) => !used.has(c.id) && who(c) === who(r) && sameDay(c, r));
    if (hit) {
      used.add(hit.id);
      match.set(r, hit);
    }
  }
  for (const r of lectures) {
    if (match.has(r)) continue;
    const hit = old.find((c) => !used.has(c.id) && c.start === r.start && sameDay(c, r));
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
    const changed = (["name", "speaker", "title", "start", "end", "date"] as const).some((k) => category[k] !== c[k]);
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
