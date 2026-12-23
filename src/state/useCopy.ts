import { useRef, useState } from "react";
import {
  copyMedia,
  emptyReport,
  mergeReports,
  onCopyProgress,
  type CopyJob,
  type CopyProgress,
  type CopyReport,
  type VideoJob,
} from "../lib/copy";
import { cancelWhile, newJobId } from "../lib/jobs";
import type { StoredDecision } from "../lib/session";
import type { Photo } from "../types/photo";
import type { Decision } from "../types/review";
import type { Video } from "../types/video";
import { savedWithin, WAIT_MS } from "./leaving";
import type { CopyStatus, ReviewData } from "./useReviewData";

/** The copy as the app sees it. */
export interface CopyActions {
  /** "copying" while a copy runs (review stays usable); "done" once finished. */
  copyStage: "idle" | "copying" | "done";
  copyProgress: CopyProgress | null;
  /** Photo copies of this session so far (all runs added up). */
  copyReport: CopyReport | null;
  /** Video copies of this session so far (null if none were copied). */
  videoReport: CopyReport | null;
  /** Per hash: being copied now, or already copied this session. Those
   * items are locked: their decision can't change any more. */
  copyState: Record<string, CopyStatus>;
  /** Accepted items not copied yet (photos + videos). */
  pendingCopies: number;
  /** Copy everything accepted so far in the background; review goes on. */
  copyNow: () => Promise<void>;
  /** Stop the running copy (the item in progress is rolled back). */
  cancelCopy: () => void;
  /** The last copy was stopped by the user before the end. */
  copyCancelled: boolean;
}

/**
 * A session map without the accepts the copy finished (or found already
 * copied). Anything decided differently meanwhile, and every reject, stays.
 */
function pruneCopied(
  map: Record<string, StoredDecision>,
  report: CopyReport,
): Record<string, StoredDecision> {
  const next = { ...map };
  for (const h of [...report.copiedHashes, ...report.alreadyCopied]) {
    if (next[h]?.kind === "accept") delete next[h];
  }
  return next;
}

/** Copies what is kept in `review` in the background, and locks it there. */
export function useCopy({
  review,
  photos,
  videos,
  dest,
  blocked,
  flush,
  saveSoon,
  setCancelling,
  onCopied,
}: {
  review: ReviewData;
  photos: Photo[];
  videos: Video[];
  /** The destination of the review. */
  dest: () => string | null;
  /** No copy may start now. */
  blocked: () => boolean;
  /** Save decisions now, and soon. */
  flush: () => Promise<boolean>;
  saveSoon: () => void;
  setCancelling: (on: boolean) => void;
  /** Some items were just locked for good. */
  onCopied: () => void;
}) {
  const { decisions, videoDecisions, decisionsRef, videoDecisionsRef, reviewedRef, videoReviewedRef } = review;
  const { copyState, copyStateRef, setCopyState, isLocked } = review;
  const [copyStage, setCopyStage] = useState<"idle" | "copying" | "done">("idle");
  const [copyProgress, setCopyProgress] = useState<CopyProgress | null>(null);
  const [copyReport, setCopyReport] = useState<CopyReport | null>(null);
  const [videoReport, setVideoReport] = useState<CopyReport | null>(null);
  const [copyCancelled, setCopyCancelled] = useState(false);
  const copyJob = useRef<string | null>(null);
  /** The running copy was told to stop, maybe before the backend started it. */
  const copyStopped = useRef(false);
  /** Settles when the running copy has ended (cancelled or not). */
  const copyRun = useRef<Promise<void> | null>(null);
  /** Done waits for the running copy to end (Copy was clicked there). */
  const finishAfterCopy = useRef(false);

  function updateCopyState(change: (prev: Record<string, CopyStatus>) => Record<string, CopyStatus>) {
    setCopyState(change(copyStateRef.current));
  }

  /** A new scan: nothing copied yet in it. */
  function reset() {
    setCopyState({});
    setCopyStage("idle");
    setCopyProgress(null);
    setCopyReport(null);
    setVideoReport(null);
    setCopyCancelled(false);
    finishAfterCopy.current = false;
  }

  /** The review is open again; a running copy goes on without Done waiting. */
  function leaveDone() {
    finishAfterCopy.current = false;
    setCopyStage((s) => (s === "done" ? "idle" : s));
  }

  /** Accepted items that still need copying, from the latest decisions. */
  function pendingJobs(): { photos: CopyJob[]; videos: VideoJob[] } {
    const jobs: CopyJob[] = [];
    photos.forEach((p, i) => {
      const d = decisionsRef.current[i];
      // Queued "add RAW" of an earlier photo counts; copying/copied don't.
      if (d?.kind !== "accept" || !p.hash || copyStateRef.current[p.hash]) return;
      jobs.push({
        baseName: p.baseName,
        jpgPath: p.jpgPath,
        arwPath: p.arwPath,
        hash: p.hash,
        includeArw: d.includeArw,
        newName: d.newName || undefined,
      });
    });
    const videoJobs: VideoJob[] = [];
    videos.forEach((v, i) => {
      const d = videoDecisionsRef.current[i];
      if (d?.kind !== "accept" || !v.hash || isLocked(v.hash)) return;
      videoJobs.push({
        baseName: v.baseName,
        path: v.path,
        hash: v.hash,
        newName: d.newName || undefined,
      });
    });
    return { photos: jobs, videos: videoJobs };
  }

  /** The copy asked for in Done is over: Done sums it up. */
  function showSummary() {
    finishAfterCopy.current = false;
    setCopyStage("done");
  }

  /**
   * Copy every accepted item not copied yet. Runs in the background: the
   * review stays usable, and the copied items are locked as they finish.
   * `only` leaves the others waiting. Not while a scan is about to replace
   * the review.
   */
  async function copyNow(only?: ReadonlySet<string>) {
    const to = dest();
    if (!to || copyJob.current || blocked()) return;
    const all = pendingJobs();
    const known = new Set([...all.photos, ...all.videos].map((j) => j.hash));
    const pending = only
      ? { photos: all.photos.filter((j) => only.has(j.hash)), videos: all.videos.filter((j) => only.has(j.hash)) }
      : all;
    const hashes = [...pending.photos, ...pending.videos].map((j) => j.hash);
    if (hashes.length === 0) {
      if (finishAfterCopy.current) showSummary();
      return;
    }

    const job = newJobId("copy");
    copyJob.current = job;
    copyStopped.current = false;
    let ended = () => {};
    copyRun.current = new Promise<void>((resolve) => (ended = resolve));
    updateCopyState((prev) => {
      const next = { ...prev };
      for (const h of hashes) next[h] = "copying";
      return next;
    });
    setCopyStage("copying");
    setCopyProgress(null);
    setCopyCancelled(false);
    setCancelling(false);
    await savedWithin(flush(), WAIT_MS);
    const unlisten = await onCopyProgress((p) => {
      if (p.jobId === job) setCopyProgress(p);
    });

    let cancelled = false;
    try {
      const report = await copyMedia(to, job, pending.photos, pending.videos, () => copyStopped.current);
      cancelled = report.cancelled;
      setCopyCancelled(cancelled);
      setCopyReport((prev) => mergeReports(prev, report.photos));
      if (pending.videos.length > 0) setVideoReport((prev) => mergeReports(prev, report.videos));
      const copied = new Set([
        ...report.photos.copiedHashes,
        ...report.photos.alreadyCopied,
        ...report.videos.copiedHashes,
        ...report.videos.alreadyCopied,
      ]);
      updateCopyState((prev) => {
        const next = { ...prev };
        for (const h of hashes) {
          if (copied.has(h)) next[h] = "copied";
          else delete next[h]; // failed or not reached: pending again
        }
        return next;
      });
      // Copied media now lives in the manifest. Accepts that failed stay in
      // the session (with their ARW and rename choices) for the next try.
      reviewedRef.current = pruneCopied(reviewedRef.current, report.photos);
      videoReviewedRef.current = pruneCopied(videoReviewedRef.current, report.videos);
      onCopied();
    } catch (err) {
      setCopyReport((prev) => mergeReports(prev, emptyReport([String(err)])));
      updateCopyState((prev) => {
        const next = { ...prev };
        for (const h of hashes) delete next[h];
        return next;
      });
      cancelled = true; // don't loop on a broken destination
    } finally {
      copyJob.current = null;
      copyRun.current = null;
      ended();
      setCancelling(false);
      unlisten();
      saveSoon();
      setCopyStage("idle");
    }

    if (finishAfterCopy.current) {
      // Photos accepted while that copy ran get their turn before the summary
      // (failed ones once more with them, but never in a loop).
      const more = pendingJobs();
      const fresh = [...more.photos, ...more.videos].map((j) => j.hash).filter((h) => !known.has(h));
      if (!cancelled && fresh.length > 0) void copyNow(only && new Set(fresh));
      else showSummary();
    }
  }

  /** Copy (`only` these) and sum it up in Done at the end. */
  async function finish(only?: readonly string[]) {
    finishAfterCopy.current = true;
    // A running copy sums up when it ends.
    if (!copyJob.current) await copyNow(only && new Set(only));
  }

  function stopCopy() {
    const id = copyJob.current;
    if (!id) return;
    copyStopped.current = true;
    void cancelWhile(id, () => copyJob.current === id).catch((err) => console.error("Cancel failed:", err));
  }

  function cancelCopy() {
    setCancelling(true);
    finishAfterCopy.current = false;
    stopCopy();
  }

  function countPending(): number {
    const open = (ds: (Decision | undefined)[], items: { hash?: string }[]) =>
      ds.filter((d, i) => d?.kind === "accept" && !copyState[items[i]?.hash ?? ""]).length;
    return open(decisions, photos) + open(videoDecisions, videos);
  }

  const app: CopyActions = {
    copyStage,
    copyProgress,
    copyReport,
    videoReport,
    copyState,
    pendingCopies: countPending(),
    copyNow: () => copyNow(),
    cancelCopy,
    copyCancelled,
  };
  return {
    app,
    reset,
    leaveDone,
    finish,
    stopCopy,
    isRunning: () => !!copyJob.current,
    /** Settles when the running copy has ended (cancelled or not). */
    ended: () => copyRun.current,
  };
}
