import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

/** One accepted photo to copy (sent to the backend). */
export interface CopyJob {
  baseName: string;
  jpgPath?: string;
  arwPath?: string;
  /** Identity hash (JPG, else ARW) from the scan: the manifest key. */
  hash: string;
  includeArw: boolean;
  newName?: string;
}

/** Result of the copy batch. */
export interface CopyReport {
  copied: number;
  filesCopied: number;
  errors: string[];
  /** Hashes copied in this batch. */
  copiedHashes: string[];
  /** Hashes the manifest already had (nothing copied). */
  alreadyCopied: string[];
  /** Items that failed; their decisions stay for a retry. */
  failed: { hash: string; name: string; error: string }[];
}

/** A report for when nothing could be copied at all. */
export function emptyReport(errors: string[] = []): CopyReport {
  return { copied: 0, filesCopied: 0, errors, copiedHashes: [], alreadyCopied: [], failed: [] };
}

/** The reports of a session's copy runs added up. An item tried again counts
 * as it ended the last time, and what stopped an earlier run as a whole (no
 * destination) is over. */
export function mergeReports(a: CopyReport | null, b: CopyReport): CopyReport {
  if (!a) return b;
  const again = new Set([...b.copiedHashes, ...b.alreadyCopied, ...b.failed.map((f) => f.hash)]);
  const still = a.failed.filter((f) => !again.has(f.hash));
  return {
    copied: a.copied + b.copied,
    filesCopied: a.filesCopied + b.filesCopied,
    errors: [...still.map(failedLine), ...b.errors],
    copiedHashes: [...a.copiedHashes, ...b.copiedHashes],
    alreadyCopied: [...a.alreadyCopied, ...b.alreadyCopied],
    failed: [...still, ...b.failed],
  };
}

/** A failed item as the backend writes it in `errors`. */
function failedLine(f: CopyReport["failed"][number]): string {
  return `${f.name}: ${f.error}`;
}

/** Errors of the run itself, not of one of its items. */
export function runErrors(report: CopyReport | null): string[] {
  if (!report) return [];
  const items = new Set(report.failed.map(failedLine));
  return report.errors.filter((e) => !items.has(e));
}

/** Photos and videos of one copy run. */
export interface MediaCopyReport {
  photos: CopyReport;
  videos: CopyReport;
  /** Stopped by the user; the item in progress was rolled back. */
  cancelled: boolean;
}

/** Copy progress (event `copy://progress`). */
export interface CopyProgress {
  jobId: string;
  done: number;
  total: number;
  bytesDone: number;
  bytesTotal: number;
  /** Name of the item being copied. */
  current: string;
}

/** One accepted video clip to copy (sent to the backend). */
export interface VideoJob {
  baseName: string;
  path: string;
  hash: string;
  newName?: string;
}

/** Copy accepted photos and clips into the destination folder (photos by
 * the jpg/raw/unique rules, clips to video/ or unique/video/). Nothing is
 * copied when `stopped` already: the backend can't be told before it starts. */
export async function copyMedia(
  destDir: string,
  jobId: string,
  photos: CopyJob[],
  videos: VideoJob[],
  stopped: () => boolean,
): Promise<MediaCopyReport> {
  if (stopped()) return { photos: emptyReport(), videos: emptyReport(), cancelled: true };
  return invoke<MediaCopyReport>("copy_media", { destDir, jobId, photos, videos });
}

/** Subscribe to copy progress. Returns an unsubscribe function. */
export async function onCopyProgress(
  cb: (p: CopyProgress) => void,
): Promise<UnlistenFn> {
  return listen<CopyProgress>("copy://progress", (e) => cb(e.payload));
}
