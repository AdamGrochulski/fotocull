import { invoke } from "@tauri-apps/api/core";

/** What a cancelled backend job (scan, indexing, copy) fails with. */
export const CANCELLED = "cancelled";

let seq = 0;

/** A fresh id for a backend job, so a cancel can only stop that job. */
export function newJobId(kind: string): string {
  seq += 1;
  return `${kind}-${Date.now().toString(36)}-${seq}`;
}

/** Ask the backend to stop a running job. Unknown (finished) ids are ignored. */
export async function cancelJob(jobId: string): Promise<void> {
  await invoke("cancel_job", { jobId });
}

/** Whether an error from a job means the user stopped it. */
export function isCancelled(err: unknown): boolean {
  return String(err).includes(CANCELLED);
}

/** Below this the rate is too noisy to promise anything. */
const ETA_MIN_ELAPSED_MS = 1500;

/**
 * Seconds left, from the average rate so far, or undefined while there's too
 * little to go on.
 */
export function etaSeconds(
  startedAt: number,
  now: number,
  done: number,
  total: number,
): number | undefined {
  const elapsed = now - startedAt;
  if (elapsed < ETA_MIN_ELAPSED_MS || done <= 0 || total <= 0 || done >= total) return undefined;
  return ((total - done) * elapsed) / done / 1000;
}

/** "about 3 min left", rounded the way people say it. */
export function etaLabel(seconds: number | undefined): string {
  if (seconds === undefined) return "";
  if (seconds < 10) return "a few seconds left";
  if (seconds < 60) return `about ${Math.round(seconds / 10) * 10} s left`;
  const min = Math.round(seconds / 60);
  if (min < 60) return `about ${min} min left`;
  const h = Math.floor(min / 60);
  return `about ${h} h ${min % 60} min left`;
}
