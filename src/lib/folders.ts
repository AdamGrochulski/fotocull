import type { DirStatus, FolderRole } from "../types/fs";

/** Why a folder can't be used (keys of `t.screens.start`). */
export type FolderProblem = "notFound" | "notDir" | "noRead" | "overlap" | "noWrite";

/** What is wrong with a checked folder, or null. */
export function folderProblem(role: FolderRole, s: DirStatus): FolderProblem | null {
  if (role === "dest" && s.overlaps) return "overlap";
  if (!s.exists) return "notFound";
  if (!s.isDir) return "notDir";
  if (role === "source") return s.readable ? null : "noRead";
  return s.writable === false ? "noWrite" : null;
}

/** What to say about a folder: its problem, or how far its check got. Writing
 * in a destination is tested only once there is a source. */
export function folderNote(role: FolderRole, s: DirStatus | null): FolderProblem | "checking" | "untested" | "ok" {
  if (!s) return "checking";
  return folderProblem(role, s) ?? (role === "dest" && s.writable === null ? "untested" : "ok");
}

/** Whether a scan can start: a readable source, and a destination that can be
 * used with it and was tested for writing. */
export function canScan(source: DirStatus | null, dest: DirStatus | null): boolean {
  return (
    !!source &&
    !!dest &&
    folderProblem("source", source) === null &&
    folderProblem("dest", dest) === null &&
    dest.writable === true
  );
}
