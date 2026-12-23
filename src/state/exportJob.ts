import { useSyncExternalStore } from "react";
import {
  exportCategories,
  onExportProgress,
  type ExportItem,
  type ExportProgress,
  type ExportReport,
  type Variants,
} from "../lib/export";
import { cancelJob, isCancelled, newJobId } from "../lib/jobs";

/** The category export: it runs on when the event window closes, and the
 * top bar shows it. */
export type ExportJob =
  | { kind: "idle" }
  | { kind: "running"; jobId: string; progress?: ExportProgress; cancelling?: boolean }
  /** `photos` were to go out, each in this many `sizes`. */
  | { kind: "done"; destDir: string; report: ExportReport; photos: number; sizes: number }
  | { kind: "failed"; destDir: string; error: string };

let job: ExportJob = { kind: "idle" };
const listeners = new Set<() => void>();

function set(next: ExportJob) {
  job = next;
  listeners.forEach((l) => l());
}

export function useExportJob(): ExportJob {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => job,
  );
}

/** Start the export unless one is running. */
export async function startExport(destDir: string, items: ExportItem[], variants: Variants): Promise<void> {
  if (job.kind === "running") return;
  const jobId = newJobId("export");
  set({ kind: "running", jobId });
  const stop = await onExportProgress((p) => {
    if (job.kind === "running" && p.jobId === jobId) set({ ...job, progress: p });
  });
  try {
    const report = await exportCategories(destDir, jobId, items, variants, false);
    set({ kind: "done", destDir, report, photos: items.length, sizes: Number(variants.full) + Number(variants.web) });
  } catch (e) {
    set(isCancelled(e) ? { kind: "idle" } : { kind: "failed", destDir, error: String(e) });
  } finally {
    stop();
  }
}

export function cancelExport() {
  if (job.kind !== "running" || job.cancelling) return;
  set({ ...job, cancelling: true });
  void cancelJob(job.jobId);
}

/** Forget a finished export's outcome (something changed since). */
export function clearExport() {
  if (job.kind !== "running") set({ kind: "idle" });
}
