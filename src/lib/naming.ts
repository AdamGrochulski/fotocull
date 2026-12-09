import type { Category, EventInfo } from "./event";
import { sanitizeName } from "./names";

/** `Kowalski_001`. */
export const DEFAULT_PATTERN = "{name}_{nr}";
export const PATTERN_TOKENS = ["{name}", "{nr}", "{date}", "{orig}"] as const;

/** How the category folders are made, the same on every computer. */
export interface ExportSettings {
  /** File names: `{name}` the category's file name, `{nr}` the photo's
   * number in it (001), `{date}` the day it was taken, `{orig}` its name in
   * the archive. */
  pattern: string;
  /** No Polish letters or spaces in file names. */
  ascii: boolean;
  /** `web/`: 2048 px, sRGB, no GPS. */
  web: boolean;
  /** `full/`: the photo as it is. */
  full: boolean;
}

/** The event's export settings; anything missing or malformed is the default. */
export function exportSettings(info: EventInfo): ExportSettings {
  const pattern = typeof info.exportPattern === "string" ? info.exportPattern.trim() : "";
  return {
    pattern: pattern || DEFAULT_PATTERN,
    ascii: info.exportAscii !== false,
    web: info.exportWeb !== false,
    full: info.exportFull !== false,
  };
}

/** A pattern without a number or the original name gives every photo of a
 * category the same name (the app then adds `_1`, `_2`, ...). */
export function patternNumbers(pattern: string): boolean {
  return pattern.includes("{nr}") || pattern.includes("{orig}");
}

/** Surnames of the speakers: the last word of each ("Jan Kowalski" ->
 * "Kowalski", "Anna Nowak-Kowalska" -> "Nowak-Kowalska"), several joined
 * with `_`. Anything in brackets (a company) is left out. */
export function surnames(speaker: string): string {
  return speaker
    .replace(/\([^)]*\)/g, " ")
    .split(/\s*(?:[,&/+]|\s(?:i|and|oraz)\s)\s*/i)
    .map((p) => p.trim().split(/\s+/).pop() ?? "")
    .filter(Boolean)
    .join("_");
}

/** What `{name}` is for a category when none was typed: the speaker's surname
 * for a lecture, the category's name otherwise. */
export function defaultFileName(cat: Category): string {
  return (cat.kind === "lecture" && cat.speaker && surnames(cat.speaker)) || cat.name;
}

export function categoryFileName(cat: Category): string {
  return cat.fileName?.trim() || defaultFileName(cat);
}

const FOLD: Record<string, string> = {
  ł: "l",
  Ł: "L",
  đ: "d",
  Đ: "D",
  ø: "o",
  Ø: "O",
  ß: "ss",
  æ: "ae",
  Æ: "AE",
  œ: "oe",
  Œ: "OE",
};

/** Latin letters without their marks: "Wiśniewski Łukasz" -> "Wisniewski Lukasz". */
export function toAscii(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[łŁđĐøØßæÆœŒ]/g, (c) => FOLD[c]);
}

export interface NameParts {
  name: string;
  nr: number;
  /** Digits of the number: 3, or more for a category of 1000 photos. */
  width: number;
  date?: string;
  orig?: string;
}

/** Digits for numbering `count` photos: at least three. */
export function numberWidth(count: number): number {
  return Math.max(3, String(count).length);
}

/** A file name (without extension) from the pattern. */
export function fileStem(pattern: string, parts: NameParts, ascii: boolean): string {
  const nr = String(parts.nr).padStart(parts.width, "0");
  const values: Record<string, string> = { name: parts.name, nr, date: parts.date ?? "", orig: parts.orig ?? "" };
  let out = pattern.replace(/\{(name|nr|date|orig)\}/g, (_, k: string) => values[k]);
  if (ascii) out = toAscii(out).trim().replace(/\s+/g, "-");
  return sanitizeName(out) || nr;
}
