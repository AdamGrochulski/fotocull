import type { Photo } from "../../types/photo";

interface Day {
  y: number;
  m: number;
  d: number;
}

function dayOf(capturedAt: string | null | undefined): Day | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(capturedAt ?? "");
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  // A camera with no clock set writes zeros.
  return y > 0 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? { y, m: mo, d } : null;
}

const order = (a: Day) => a.y * 10_000 + a.m * 100 + a.d;

/** The days the photos were taken: "October 15", "October 15-17",
 * "October 30 - November 2", with the year when it isn't `thisYear`. Null
 * when no photo has a time. */
export function daysOf(photos: Photo[], lang: string, thisYear = new Date().getFullYear()): string | null {
  let from: Day | null = null;
  let to: Day | null = null;
  for (const p of photos) {
    const day = dayOf(p.meta?.capturedAt);
    if (!day) continue;
    if (!from || order(day) < order(from)) from = day;
    if (!to || order(day) > order(to)) to = day;
  }
  if (!from || !to) return null;
  const years = from.y !== thisYear || to.y !== thisYear;
  const text = ({ y, m, d }: Day) =>
    new Intl.DateTimeFormat(lang, { day: "numeric", month: "long", year: years ? "numeric" : undefined, timeZone: "UTC" }).format(
      new Date(Date.UTC(y, m - 1, d)),
    );
  if (order(from) === order(to)) return text(from);
  // The day comes before the year in both languages.
  if (from.y === to.y && from.m === to.m) return text(to).replace(String(to.d), `${from.d}-${to.d}`);
  return `${text(from)} - ${text(to)}`;
}

/** At most `n` items spread evenly over the list, in its order. */
export function spread<T>(items: T[], n: number): T[] {
  if (items.length <= n) return items;
  return Array.from({ length: n }, (_, i) => items[Math.floor(((i + 0.5) * items.length) / n)]);
}

/** How many photos have a RAW, and how many have nothing else. */
export function rawCounts(photos: Photo[]): { raw: number; only: number } {
  let raw = 0;
  let only = 0;
  for (const p of photos) {
    if (!p.arwPath) continue;
    raw++;
    if (!p.jpgPath) only++;
  }
  return { raw, only };
}

/** A path by its last two folders: "Photos / Conference 2026". */
export function shortPath(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  return parts.length ? parts.slice(-2).join(" / ") : path;
}
