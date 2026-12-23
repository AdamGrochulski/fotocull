import type { IndexResult } from "../lib/index";
import type { DecisionMap } from "../lib/session";
import { identityPath, type Photo } from "../types/photo";
import type { Video } from "../types/video";
import type { EarlierStatus } from "./decisions";

/** A file or folder that couldn't be read. */
export interface Unread {
  path: string;
  error: string;
}

/** Index results keyed by file path. */
export function byPath(results: IndexResult[]): Map<string, IndexResult> {
  return new Map(results.map((r) => [r.path, r]));
}

/** Capture time, then name (then folder) for files without an EXIF time. */
function byCaptureTime(a: Photo, b: Photo): number {
  const ta = a.meta?.capturedAt ?? "";
  const tb = b.meta?.capturedAt ?? "";
  if (ta && tb && ta !== tb) return ta < tb ? -1 : 1;
  if (!!ta !== !!tb) return ta ? -1 : 1;
  return (
    a.baseName.localeCompare(b.baseName) || a.sourceDir.localeCompare(b.sourceDir)
  );
}

/** The readable photos of a scan, each once and in shooting order, and which
 * of them were handled in an earlier session (`skipped` counts those). */
export function sortPhotos(found: Photo[], index: Map<string, IndexResult>, reviewed: DecisionMap) {
  // One photo per content hash: the same file in two card folders is shown
  // and copied once. The copy with an ARW companion wins.
  const everything: Photo[] = [];
  const byHash = new Map<string, number>();
  const copied = new Map<string, { hasArw: boolean }>();
  const bad: Unread[] = [];
  let dupes = 0;
  for (const p of found) {
    const r = index.get(identityPath(p) ?? "");
    if (!r?.hash) {
      bad.push({ path: identityPath(p) ?? p.baseName, error: r?.error ?? "not indexed" });
      continue;
    }
    if (r.copied) copied.set(r.hash, r.copied);
    const photo = { ...p, hash: r.hash, meta: r.meta };
    const seen = byHash.get(r.hash);
    if (seen === undefined) {
      byHash.set(r.hash, everything.length);
      everything.push(photo);
    } else {
      dupes++;
      if (!everything[seen].arwPath && photo.arwPath) everything[seen] = photo;
    }
  }
  // Handled in an earlier session: hidden from the review, but a reject
  // can be restored and a photo copied without its ARW can still get it.
  const listed: Photo[] = [];
  const earlier: Record<string, EarlierStatus> = {};
  let skipped = 0;
  for (const p of everything) {
    const hash = p.hash!;
    const c = copied.get(hash);
    if (c) {
      skipped++;
      // Listed for its labels; a pair whose ARW stayed behind can still get it.
      earlier[hash] = c.hasArw || !p.jpgPath || !p.arwPath ? "copied" : "noRaw";
    } else if (reviewed[hash]?.kind === "reject") {
      skipped++;
      earlier[hash] = "rejected";
    }
    listed.push(p);
  }
  // Shooting order: capture time first (folders and file-number resets
  // don't matter), then name for files without EXIF time.
  listed.sort(byCaptureTime);
  return { listed, earlier, skipped, dupes, bad };
}

/** The clips of a scan that are still to review, each once. */
export function sortClips(found: Video[], index: Map<string, IndexResult>, reviewed: DecisionMap) {
  const remaining: Video[] = [];
  const seen = new Set<string>();
  const bad: Unread[] = [];
  let skipped = 0;
  let dupes = 0;
  for (const v of found) {
    const r = index.get(v.path);
    if (!r?.hash) {
      bad.push({ path: v.path, error: r?.error ?? "not indexed" });
      continue;
    }
    if (seen.has(r.hash)) {
      dupes++;
      continue;
    }
    seen.add(r.hash);
    if (r.copied || reviewed[r.hash]?.kind === "reject") {
      skipped++;
      continue;
    }
    remaining.push({ ...v, hash: r.hash });
  }
  return { remaining, skipped, dupes, bad };
}
