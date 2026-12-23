import type { DirStatus, FolderRole } from "../types/fs";

/** Why a folder can't be used (keys of `t.screens.start`). */
export type FolderProblem = "notFound" | "notDir" | "noRead" | "overlap" | "noWrite";

/** What is wrong with a checked folder, or null. A destination not tested for
 * writing yet (no source to keep it apart from) has no problem so far. */
export function folderProblem(role: FolderRole, s: DirStatus): FolderProblem | null {
  if (role === "dest" && s.overlaps) return "overlap";
  if (!s.exists) return "notFound";
  if (!s.isDir) return "notDir";
  if (role === "source") return s.readable ? null : "noRead";
  return s.writable === false ? "noWrite" : null;
}

/** Whether a scan can start: a readable source, and a destination apart from
 * it that was tested for writing. */
export function canScan(source: DirStatus | null, dest: DirStatus | null): boolean {
  return (
    !!source &&
    !!dest &&
    folderProblem("source", source) === null &&
    folderProblem("dest", dest) === null &&
    dest.writable === true
  );
}
