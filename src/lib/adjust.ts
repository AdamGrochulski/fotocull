/** Quick JPG corrections: exposure, white balance, contrast, straightening.
 * The tone tables are the same as `src-tauri/src/adjust.rs` builds for the
 * export, so the live preview shows what the export writes. */

export interface Adjust {
  /** Exposure in stops. */
  ev: number;
  /** Warmer (+) or cooler (-). */
  temp: number;
  /** Magenta (+) or green (-). */
  tint: number;
  contrast: number;
  /** Degrees, clockwise. */
  angle: number;
}

export type AdjustKey = keyof Adjust;

/** Moderate ranges: an 8-bit JPG has little room. [min, max, step] */
export const ADJUST_RANGE: Record<AdjustKey, [number, number, number]> = {
  ev: [-1.5, 1.5, 0.05],
  temp: [-50, 50, 1],
  tint: [-50, 50, 1],
  contrast: [-50, 50, 1],
  angle: [-10, 10, 0.1],
};

export const ADJUST_KEYS: AdjustKey[] = ["ev", "temp", "tint", "contrast", "angle"];

export const NO_ADJUST: Adjust = { ev: 0, temp: 0, tint: 0, contrast: 0, angle: 0 };

/** Within range and on its step (undefined when not a correction). */
export function clampAdjust(raw: unknown): Adjust | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const out = { ...NO_ADJUST };
  for (const k of ADJUST_KEYS) {
    const v = r[k];
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    const [min, max, step] = ADJUST_RANGE[k];
    out[k] = Number((Math.round(Math.min(max, Math.max(min, v)) / step) * step).toFixed(2)) || 0;
  }
  return out;
}

/** The same, and undefined when it changes nothing. A photo's own may still
 * be "nothing": it keeps the category's away (`clampAdjust`). */
export function normalizeAdjust(raw: unknown): Adjust | undefined {
  const a = clampAdjust(raw);
  return isNoAdjust(a) ? undefined : a;
}

export function isNoAdjust(a: Adjust | undefined): boolean {
  return !a || ADJUST_KEYS.every((k) => a[k] === 0);
}

export function changesTone(a: Adjust | undefined): boolean {
  return !!a && (a.ev !== 0 || a.temp !== 0 || a.tint !== 0 || a.contrast !== 0);
}

/** A photo's correction in one category: its own if it has one. */
export function effectiveAdjust(
  own: Adjust | undefined,
  category: Adjust | undefined,
): { adjust?: Adjust; own: boolean } {
  if (own) return { adjust: own, own: true };
  return { adjust: category, own: false };
}

function toLinear(v: number): number {
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function toSrgb(v: number): number {
  return v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** White balance gains, scaled so a grey keeps its brightness. */
export function gains(a: Adjust): [number, number, number] {
  const t = a.temp / 50;
  const m = a.tint / 50;
  const r = 2 ** (0.25 * t + 0.075 * m);
  const g = 2 ** (-0.15 * m);
  const b = 2 ** (-0.25 * t + 0.075 * m);
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [r / y, g / y, b / y];
}

/** A slider's value as shown: "+0.30 EV", "-12", "1.5°". */
export function formatAdjust(k: AdjustKey, v: number, decimal = "."): string {
  const sign = v > 0 ? "+" : "";
  if (k === "ev") return `${sign}${v.toFixed(2).replace(".", decimal)} EV`;
  if (k === "angle") return `${v.toFixed(1).replace(".", decimal)}°`;
  return `${sign}${v}`;
}

/** "Exposure +0.30 EV, Straighten 1.5°": the values that change something. */
export function describeAdjust(a: Adjust, words: Record<AdjustKey, string> & { decimal?: string }): string {
  return ADJUST_KEYS.filter((k) => a[k] !== 0)
    .map((k) => `${words[k]} ${formatAdjust(k, a[k], words.decimal)}`)
    .join(", ");
}

/** Per channel, an 8-bit value in, an 8-bit value out. */
export function toneTables(a: Adjust): [Uint8Array, Uint8Array, Uint8Array] {
  const gain = gains(a);
  const exposure = 2 ** a.ev;
  const k = a.contrast / 50;
  const make = (c: number) => {
    const t = new Uint8Array(256);
    for (let v = 0; v < 256; v++) {
      const s = toSrgb(clamp01(toLinear(v / 255) * exposure * gain[c]));
      t[v] = Math.round(clamp01(s - k * s * (1 - s) * (1 - 2 * s)) * 255);
    }
    return t;
  };
  return [make(0), make(1), make(2)];
}

/** Apply tone tables to RGBA pixels in place. */
export function applyTables(data: Uint8ClampedArray, t: [Uint8Array, Uint8Array, Uint8Array]) {
  const [r, g, b] = t;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r[data[i]];
    data[i + 1] = g[data[i + 1]];
    data[i + 2] = b[data[i + 2]];
  }
}

/** How much of a `w` x `h` picture turned by `angle` degrees stays when cut
 * to its own proportions without empty corners. */
export function cropScale(w: number, h: number, angle: number): number {
  const t = (Math.abs(angle) * Math.PI) / 180;
  const sin = Math.sin(t);
  const cos = Math.cos(t);
  return Math.min(w / (w * cos + h * sin), h / (w * sin + h * cos));
}

/** "+0.3 EV, warmer 10, contrast +15, 1.2°": short, for a tooltip. */
export function adjustKeyString(a: Adjust): string {
  return `ev${a.ev.toFixed(2)},t${a.temp.toFixed(0)},m${a.tint.toFixed(0)},c${a.contrast.toFixed(0)},a${a.angle.toFixed(1)}`;
}
