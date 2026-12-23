import type { ArchivePhoto, ExportReport } from "../../lib/export";
import type { Photo } from "../../types/photo";
import type { Decision } from "../../types/review";

/** Files an export with this dry run would touch. */
export function changesOf(dry: ExportReport): number {
  return dry.added + dry.renamed + dry.removed;
}

/** What the last export and the dry run say. */
export type ExportStatus = "never" | "upToDate" | "changed";

export function exportStatus(dry: ExportReport): ExportStatus {
  // Files of its own that are there, or would go, were exported before.
  if (dry.kept + dry.renamed + dry.removed === 0) return "never";
  return changesOf(dry) === 0 ? "upToDate" : "changed";
}

/** The finished export no longer tells how things are: something changed since.
 * One that was stopped or had errors is expected to have more to do. */
export function outdated(report: ExportReport, dry: ExportReport): boolean {
  return !report.cancelled && report.errors.length === 0 && changesOf(dry) > 0;
}

/** Why nothing can be exported now, as a text of `done.send`. */
export type Blocked = "reading" | "noVariant" | "whenCopied" | "copyFirst" | "noCopied" | null;

export function exportBlocked(s: {
  read: boolean;
  variants: boolean;
  copying: boolean;
  /** Copied photos with a category. */
  ready: number;
  /** Kept ones with a category that aren't copied. */
  waiting: number;
  /** Files of an earlier export that should go. */
  leftovers: number;
}): Blocked {
  if (s.copying) return "whenCopied";
  if (!s.read) return "reading";
  if (!s.variants) return "noVariant";
  if (s.ready > 0 || s.leftovers > 0) return null;
  return s.waiting > 0 ? "copyFirst" : "noCopied";
}

/** The archive as it will be once everything kept is copied, for the counts
 * shown before that. */
export function withKept(
  archive: readonly ArchivePhoto[],
  photos: readonly Photo[],
  decisions: readonly (Decision | undefined)[],
): ArchivePhoto[] {
  const have = new Set(archive.map((p) => p.hash));
  const out = [...archive];
  photos.forEach((p, i) => {
    if (decisions[i]?.kind !== "accept" || !p.hash || have.has(p.hash)) return;
    const name = decisions[i].newName || p.baseName;
    out.push({ hash: p.hash, jpg: p.jpgPath ? `jpg/${name}.JPG` : null, present: true, meta: p.meta });
  });
  return out;
}
