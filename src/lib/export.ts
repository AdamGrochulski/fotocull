import { effectiveAdjust, isNoAdjust, type Adjust } from "./adjust";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { MediaMeta } from "../types/photo";
import type { Category, Clock, LabelOverrides } from "./event";
import { autoCategory, correctedMs, effectiveLabels, formatLocal, lectureSlots } from "./labels";
import { categoryFileName, fileStem, numberWidth, type ExportSettings } from "./naming";

/** A photo in the destination's archive. */
export interface ArchivePhoto {
  hash: string;
  /** Its JPG relative to the destination (none: ARW only). */
  jpg?: string | null;
  /** The JPG is on this disk (another computer's copy may not have synced). */
  present: boolean;
  /** EXIF of the JPG, unless the scan already had it. */
  meta?: MediaMeta | null;
}

/** A category folder and the photo's file name there (no extension). */
export interface Place {
  folder: string;
  name: string;
  /** The photo's correction in this category (its own, or the category's). */
  adjust?: Adjust;
}

/** A photo and where it goes. */
export interface ExportItem {
  hash: string;
  places: Place[];
}

/** Which versions the category folders get. */
export interface Variants {
  full: boolean;
  web: boolean;
}

export interface ExportReport {
  added: number;
  /** Own files renamed because the numbering moved. */
  renamed: number;
  removed: number;
  kept: number;
  /** Own files that should go but were edited since: left there. */
  changed: number;
  /** Photos whose JPG isn't in the archive on this disk. */
  missing: number;
  /** Another computer's files that no longer match: it updates them. */
  foreign: number;
  /** Photos exported from their retouched version. */
  retouched: number;
  /** Files in `retouched/` no photo was found for. */
  unmatched: string[];
  /** Files in `retouched/` left out for a newer version of the same photo. */
  older: string[];
  errors: string[];
  cancelled: boolean;
}

export interface ExportProgress {
  jobId: string;
  done: number;
  total: number;
  bytesDone: number;
  bytesTotal: number;
  current: string;
}

/** Every photo copied to the destination, with EXIF for those `known` lacks. */
export async function archiveMeta(destDir: string, known: string[]): Promise<ArchivePhoto[]> {
  return invoke<ArchivePhoto[]>("archive_meta", { destDir, known });
}

/** Make `export/<category>/{full,web}/` match (or, dry, count what would change). */
export async function exportCategories(
  destDir: string,
  jobId: string,
  items: ExportItem[],
  variants: Variants,
  dryRun: boolean,
): Promise<ExportReport> {
  return invoke<ExportReport>("export_categories", { destDir, jobId, items, variants, dryRun });
}

export async function onExportProgress(cb: (p: ExportProgress) => void): Promise<UnlistenFn> {
  return listen<ExportProgress>("export://progress", (e) => cb(e.payload));
}

export interface ExportPlan {
  items: ExportItem[];
  /** Photos per category id. */
  counts: Record<string, number>;
  /** The first and last file name per category id. */
  names: Record<string, [string, string]>;
  /** Labelled by hand but not in the archive: left out. */
  notCopied: number;
  /** In the archive as ARW only: nothing to put in a folder. */
  rawOnly: number;
}

/** The archive name without folder and extension: `jpg/DSC01234.JPG` -> `DSC01234`. */
function archiveStem(rel: string): string {
  const file = rel.split("/").pop() ?? rel;
  const dot = file.lastIndexOf(".");
  return dot > 0 ? file.slice(0, dot) : file;
}

/**
 * What goes where: every archived JPG with its labels (by hand, or by the
 * clock from its EXIF, the scan's when the scan has it), in order of time,
 * numbered per category in that order and named by the pattern.
 */
export function planExport(
  archive: ArchivePhoto[],
  scanMeta: ReadonlyMap<string, MediaMeta | null | undefined>,
  labels: Record<string, LabelOverrides>,
  cats: Record<string, Category>,
  clocks: Record<string, Clock>,
  date: string | undefined,
  naming: Pick<ExportSettings, "pattern" | "ascii">,
  corrections: { adjust: Record<string, Adjust>; photoAdjust: Record<string, Adjust> } = { adjust: {}, photoAdjust: {} },
): ExportPlan {
  const slots = lectureSlots(cats, date);
  const inArchive = new Set(archive.map((p) => p.hash));
  const rows: { hash: string; ids: string[]; ms?: number; orig: string }[] = [];
  const counts: Record<string, number> = {};
  let rawOnly = 0;
  for (const p of archive) {
    const meta = scanMeta.get(p.hash) ?? p.meta;
    const ms = correctedMs(meta, clocks);
    const ids = effectiveLabels(labels[p.hash], autoCategory(ms, slots, date), cats).map((l) => l.id);
    if (!ids.length) continue;
    if (!p.jpg) {
      rawOnly++;
      continue;
    }
    for (const id of ids) counts[id] = (counts[id] ?? 0) + 1;
    rows.push({ hash: p.hash, ids, ms, orig: archiveStem(p.jpg) });
  }
  rows.sort((a, b) => (a.ms === b.ms ? a.hash.localeCompare(b.hash) : (a.ms ?? Infinity) - (b.ms ?? Infinity)));
  const next: Record<string, number> = {};
  const names: Record<string, [string, string]> = {};
  const items = rows.map(({ hash, ids, ms, orig }): ExportItem => ({
    hash,
    places: ids.map((id) => {
      const nr = (next[id] = (next[id] ?? 0) + 1);
      const day = ms === undefined ? date : formatLocal(ms).date;
      const parts = { name: categoryFileName(cats[id]), nr, width: numberWidth(counts[id]), date: day, orig };
      const name = fileStem(naming.pattern, parts, naming.ascii);
      names[id] = [names[id]?.[0] ?? name, name];
      const { adjust } = effectiveAdjust(corrections.photoAdjust[hash], corrections.adjust[id]);
      return isNoAdjust(adjust) ? { folder: cats[id].name, name } : { folder: cats[id].name, name, adjust };
    }),
  }));
  const notCopied = Object.entries(labels).filter(
    ([hash, l]) => !inArchive.has(hash) && Object.entries(l).some(([id, on]) => on && cats[id]),
  ).length;
  return { items, counts, names, notCopied, rawOnly };
}
