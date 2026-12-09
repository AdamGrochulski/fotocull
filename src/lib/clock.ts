import { formatLocal, parseLocal } from "./labels";

const HOUR = 3600;
/** How close to whole hours an offset must be to suggest rounding to them. */
const NEAR_HOUR_SEC = 5 * 60;

const TYPED = /^\s*(?:(\d{4}-\d{2}-\d{2})[ T]+)?(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*$/;

/** A time as typed: `10:32`, `10.32`, `10:32:15`, or with a day in front
 * (`2026-10-13 10:32`). */
export function parseTyped(s: string): { date?: string; time: string; seconds: boolean } | undefined {
  const m = TYPED.exec(s);
  if (!m) return undefined;
  const [, date, h, min, sec] = m;
  if (Number(h) > 23 || Number(min) > 59 || (sec && Number(sec) > 59)) return undefined;
  const time = `${h.padStart(2, "0")}:${min}:${sec ?? "00"}`;
  return { date, time, seconds: sec !== undefined };
}

/**
 * The offset (seconds) that makes a photo's EXIF time read as the time it was
 * really taken. Without a day, the one that keeps the offset under 12 hours.
 * Rounded to the minute, or the second when seconds were typed.
 */
export function offsetFor(exifMs: number, typed: string, day?: string): number | undefined {
  const t = parseTyped(typed);
  if (!t) return undefined;
  const date = day || t.date || formatLocal(exifMs).date;
  const real = parseLocal(`${date}T${t.time}`);
  if (real === undefined) return undefined;
  let diff = (real - exifMs) / 1000;
  if (!day && !t.date) {
    if (diff > 12 * HOUR) diff -= 24 * HOUR;
    if (diff < -12 * HOUR) diff += 24 * HOUR;
  }
  const step = t.seconds ? 1 : 60;
  return Math.round(diff / step) * step;
}

/** The whole hours an offset is within 5 minutes of (a camera left on winter
 * time, or set in another time zone), if any. */
export function nearHours(offsetSec: number): number | undefined {
  const h = Math.round(offsetSec / HOUR);
  return h !== 0 && Math.abs(offsetSec - h * HOUR) <= NEAR_HOUR_SEC && offsetSec !== h * HOUR ? h * HOUR : undefined;
}

/** `+1:00`, `-0:05`, `+0:59:46`. */
export function formatOffset(sec: number): string {
  const sign = sec < 0 ? "-" : "+";
  const abs = Math.abs(Math.round(sec));
  const h = Math.floor(abs / HOUR);
  const m = Math.floor((abs % HOUR) / 60);
  const s = abs % 60;
  return `${sign}${h}:${String(m).padStart(2, "0")}${s ? `:${String(s).padStart(2, "0")}` : ""}`;
}

/** An offset as typed: `+1:00`, `-0:30`, `1`, `+0:59:46`, `-90 min` is not. */
export function parseOffset(s: string): number | undefined {
  const m = /^\s*([+-−])?\s*(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?\s*$/.exec(s);
  if (!m) return undefined;
  const [, sign, h, min = "0", sec = "0"] = m;
  if (Number(min) > 59 || Number(sec) > 59) return undefined;
  const v = Number(h) * HOUR + Number(min) * 60 + Number(sec);
  return sign === "-" || sign === "−" ? -v : v;
}
