/** App settings: one versioned object under `settings` in `settings.json`,
 * next to the last-used folders. Anything missing or invalid falls back to
 * its default, so an older or hand-edited file always loads. */

export type Language = "auto" | "en" | "pl";
/** Before 2.0: whether the arrow keys decide or only move. */
export type ArrowKeys = "decide" | "navigate";
/** upDown: Up keeps, Down rejects, Left and Right only move. classic: Right
 * keeps, Left rejects. */
export type KeyStyle = "upDown" | "classic";

/** Minutes without a photo that start a new block in the grid; 0 is off. */
export const GRID_BLOCK_GAPS = [0, 15, 30, 60, 120, 240] as const;
export type GridBlockGap = (typeof GRID_BLOCK_GAPS)[number];

export interface ViewPrefs {
  /** Grid stacks bursts into one cell. */
  gridStack: boolean;
  /** Zoom and position carry over to the next photo. */
  zoomLock: boolean;
  /** Compare cells zoom and pan together. */
  compareSync: boolean;
  /** Histogram panel over the photo. */
  histogram: boolean;
  /** The grid splits the shoot into blocks at gaps this long (minutes). */
  gridBlocks: GridBlockGap;
  /** With an agenda the grid is split by its lectures instead. */
  gridLectures: boolean;
}

export interface Settings {
  version: 1;
  language: Language;
  /** New decisions copy the ARW too. */
  defaultArw: boolean;
  /** Frames shot at most this many seconds apart form a burst. */
  burstGapSec: number;
  /** Read and kept, not used since 2.0: files hold its old default, so it
   * doesn't tell what anyone chose. */
  arrowKeys: ArrowKeys;
  keyStyle: KeyStyle;
  /** Moving on within a burst carries the name and ARW choice over as a draft. */
  carryInBurst: boolean;
  /** Count faces on the previews in the background. */
  detectFaces: boolean;
  /** Photos with at least this many faces get the "Group" suggestion. */
  groupFaces: number;
  recentSources: string[];
  recentDests: string[];
  view: ViewPrefs;
}

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  language: "auto",
  defaultArw: false,
  burstGapSec: 2,
  arrowKeys: "decide",
  keyStyle: "upDown",
  carryInBurst: true,
  detectFaces: true,
  groupFaces: 8,
  recentSources: [],
  recentDests: [],
  view: { gridStack: true, zoomLock: false, compareSync: true, histogram: false, gridBlocks: 60, gridLectures: true },
};

export const RECENT_MAX = 5;
export const BURST_GAP_MIN = 0.5;
export const BURST_GAP_MAX = 10;
export const GROUP_FACES_MIN = 2;
export const GROUP_FACES_MAX = 99;

export const SETTINGS_FILE = "settings.json";
export const SETTINGS_KEY = "settings";

type Raw = Record<string, unknown>;

function pick<T>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function paths(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((p): p is string => typeof p === "string" && p.length > 0).slice(0, RECENT_MAX);
}

/** A settings object from whatever the file held. */
export function normalizeSettings(raw: unknown): Settings {
  const r: Raw = raw && typeof raw === "object" ? (raw as Raw) : {};
  const v: Raw = r.view && typeof r.view === "object" ? (r.view as Raw) : {};
  const d = DEFAULT_SETTINGS;
  const gap = typeof r.burstGapSec === "number" && Number.isFinite(r.burstGapSec) ? r.burstGapSec : d.burstGapSec;
  const faces = typeof r.groupFaces === "number" && Number.isFinite(r.groupFaces) ? Math.round(r.groupFaces) : d.groupFaces;
  return {
    version: 1,
    language: pick(r.language, ["auto", "en", "pl"] as const, d.language),
    defaultArw: bool(r.defaultArw, d.defaultArw),
    burstGapSec: Math.min(BURST_GAP_MAX, Math.max(BURST_GAP_MIN, gap)),
    arrowKeys: pick(r.arrowKeys, ["decide", "navigate"] as const, d.arrowKeys),
    keyStyle: pick(r.keyStyle, ["upDown", "classic"] as const, d.keyStyle),
    carryInBurst: bool(r.carryInBurst, d.carryInBurst),
    detectFaces: bool(r.detectFaces, d.detectFaces),
    groupFaces: Math.min(GROUP_FACES_MAX, Math.max(GROUP_FACES_MIN, faces)),
    recentSources: paths(r.recentSources),
    recentDests: paths(r.recentDests),
    view: {
      gridStack: bool(v.gridStack, d.view.gridStack),
      zoomLock: bool(v.zoomLock, d.view.zoomLock),
      compareSync: bool(v.compareSync, d.view.compareSync),
      histogram: bool(v.histogram, d.view.histogram),
      gridBlocks: pick(v.gridBlocks, GRID_BLOCK_GAPS, d.view.gridBlocks),
      gridLectures: bool(v.gridLectures, d.view.gridLectures),
    },
  };
}

/** `path` first, then the others, at most `RECENT_MAX`. */
export function withRecent(list: string[], path: string): string[] {
  return [path, ...list.filter((p) => p !== path)].slice(0, RECENT_MAX);
}

/** "1.4 GB", "320 MB", "12 KB". */
export function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = unit >= 3 && value < 10 ? 1 : 0;
  return `${value.toFixed(digits)} ${units[unit]}`;
}
