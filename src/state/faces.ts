import { useSyncExternalStore } from "react";
import {
  detectFaces,
  onFacesFound,
  onFacesProgress,
  type FaceBox,
  type FaceRequest,
} from "../lib/faces";
import { cancelJob, newJobId } from "../lib/jobs";

/** Faces counted so far (by photo hash), and the background job counting
 * them. The backend caches every count, so a new scan fills this at once
 * for photos seen before. */
export type FaceJob =
  | { kind: "idle" }
  | { kind: "running"; jobId: string; done: number; total: number; cancelling?: boolean };

const faces = new Map<string, FaceBox[]>();
let version = 0;
let job: FaceJob = { kind: "idle" };
/** Hashes the running job will count. */
let inJob = new Set<string>();
/** Asked for while a job ran: counted next. */
let queued: FaceRequest[] = [];
const listeners = new Set<() => void>();

function notify() {
  version++;
  listeners.forEach((l) => l());
}

/** Called whenever counts or the job change. */
export function subscribeFaces(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

let listening: Promise<unknown> | null = null;
function listenOnce() {
  listening ??= Promise.all([
    onFacesFound((found) => {
      for (const f of found) faces.set(f.hash, f.boxes);
      notify();
    }),
    onFacesProgress((p) => {
      if (job.kind === "running" && job.jobId === p.jobId) {
        job = { ...job, done: p.done, total: p.total };
        notify();
      }
    }),
  ]);
  return listening;
}

/** A photo's faces, once counted. */
export function useFaces(hash: string | undefined): FaceBox[] | undefined {
  return useSyncExternalStore(subscribe, () => (hash ? faces.get(hash) : undefined));
}

/** Bumps whenever counts arrive, to recompute anything built from them. */
export function useFacesVersion(): number {
  return useSyncExternalStore(subscribe, () => version);
}

export function faceCount(hash: string | undefined): number | undefined {
  return hash ? faces.get(hash)?.length : undefined;
}

export function getFaces(hash: string | undefined): FaceBox[] | undefined {
  return hash ? faces.get(hash) : undefined;
}

export function useFaceJob(): FaceJob {
  return useSyncExternalStore(subscribe, () => job);
}

async function run(items: FaceRequest[]) {
  await listenOnce();
  const jobId = newJobId("faces");
  inJob = new Set(items.map((i) => i.hash));
  job = { kind: "running", jobId, done: 0, total: items.length };
  notify();
  try {
    await detectFaces(jobId, items);
  } catch (e) {
    console.error("Face count failed:", e);
  }
  if (job.kind !== "running" || job.jobId !== jobId) return;
  const stopped = !!job.cancelling;
  job = { kind: "idle" };
  inJob = new Set();
  const next = stopped ? [] : queued.filter((i) => !faces.has(i.hash));
  queued = [];
  notify();
  if (next.length) void run(next);
}

/** Count faces on these photos in the background. `replace`: they are the
 * new scan, so a job busy with other photos stops first; otherwise they wait
 * for the running job. Photos already counted are skipped. */
export function countFaces(items: FaceRequest[], replace = false) {
  const todo = items.filter((i) => !faces.has(i.hash));
  if (job.kind === "running") {
    if (todo.every((i) => inJob.has(i.hash))) return;
    if (!replace) {
      queued.push(...todo.filter((i) => !inJob.has(i.hash)));
      return;
    }
    queued = [];
    const old = job.jobId;
    job = { kind: "idle" };
    void cancelJob(old);
  }
  if (todo.length) void run(todo);
  else notify();
}

export function stopCountingFaces() {
  queued = [];
  if (job.kind !== "running" || job.cancelling) return;
  job = { ...job, cancelling: true };
  notify();
  void cancelJob(job.jobId);
}
