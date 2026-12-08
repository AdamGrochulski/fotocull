import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { MediaMeta } from "../types/photo";
import type { Category, Clock, LabelOverrides } from "./event";
import { autoCategory, correctedMs, effectiveLabels, lectureSlots } from "./labels";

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

/** A photo and the names of the categories it goes to. */
export interface ExportItem {
  hash: string;
  folders: string[];
}

export interface ExportReport {
  added: number;
  removed: number;
  kept: number;
  /** Own files whose label is gone but that were edited since: left there. */
  changed: number;
  /** Photos whose JPG isn't in the archive on this disk. */
  missing: number;
  /** Files no longer wanted that another computer put there. */
  foreign: number;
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

/** Make `export/<category>/full/` match the labels (or, dry, count what would change). */
export async function exportCategories(
  destDir: string,
  jobId: string,
  items: ExportItem[],
  dryRun: boolean,
): Promise<ExportReport> {
  return invoke<ExportReport>("export_categories", { destDir, jobId, items, dryRun });
}

export async function onExportProgress(cb: (p: ExportProgress) => void): Promise<UnlistenFn> {
  return listen<ExportProgress>("export://progress", (e) => cb(e.payload));
}

export interface ExportPlan {
  items: ExportItem[];
  /** Photos per category id. */
  counts: Record<string, number>;
  /** Labelled by hand but not in the archive: left out. */
  notCopied: number;
  /** In the archive as ARW only: nothing to put in a folder. */
  rawOnly: number;
}

/**
 * What goes where: every archived JPG with its labels (by hand, or by the
 * clock from its EXIF, the scan's when the scan has it). In order of time.
 */
export function planExport(
  archive: ArchivePhoto[],
  scanMeta: ReadonlyMap<string, MediaMeta | null | undefined>,
  labels: Record<string, LabelOverrides>,
  cats: Record<string, Category>,
  clocks: Record<string, Clock>,
  date: string | undefined,
): ExportPlan {
  const slots = lectureSlots(cats, date);
  const inArchive = new Set(archive.map((p) => p.hash));
  const rows: { item: ExportItem; ms?: number }[] = [];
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
    rows.push({ item: { hash: p.hash, folders: ids.map((id) => cats[id].name) }, ms });
  }
  rows.sort((a, b) =>
    a.ms === b.ms ? a.item.hash.localeCompare(b.item.hash) : (a.ms ?? Infinity) - (b.ms ?? Infinity),
  );
  const notCopied = Object.entries(labels).filter(
    ([hash, l]) => !inArchive.has(hash) && Object.entries(l).some(([id, on]) => on && cats[id]),
  ).length;
  return { items: rows.map((r) => r.item), counts, notCopied, rawOnly };
}
