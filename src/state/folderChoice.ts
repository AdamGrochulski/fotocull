import { canScan } from "../lib/folders";
import type { DirStatus, FolderRole } from "../types/fs";

/** A folder on the start screen. No status: not checked yet. */
export interface Folder {
  path: string | null;
  status: DirStatus | null;
}

export type Folders = Record<FolderRole, Folder> & {
  /** A check is running; no scan can start until it ends. */
  checking: boolean;
};

export type FolderPaths = Record<FolderRole, string | null>;

const NONE: Folder = { path: null, status: null };
export const NO_FOLDERS: Folders = { source: NONE, dest: NONE, checking: false };

/** For a check that failed itself: the folder can't be used. */
const FAILED: DirStatus = { exists: true, isDir: true, readable: false, writable: false, overlaps: false };

/** The source and destination picked for the next scan. A picked path shows at
 * once; `check` looks at both, and only the last choice's answer counts.
 * `show` gets every change. */
export function folderChoice(
  check: (source: string | null, dest: string | null) => Promise<Record<FolderRole, DirStatus | null>>,
  show: (folders: Folders) => void,
) {
  let now = NO_FOLDERS;

  function set(next: Folders) {
    now = next;
    show(next);
  }

  async function use({ source, dest }: FolderPaths) {
    // The source is checked on its own, the destination against the source.
    const status = source === now.source.path ? now.source.status : null;
    const mine: Folders = { source: { path: source, status }, dest: { path: dest, status: null }, checking: true };
    set(mine);
    const result = await check(source, dest).catch((err) => {
      console.error("Cannot check the folders:", err);
      return { source: source ? FAILED : null, dest: dest ? FAILED : null };
    });
    if (now !== mine) return; // another choice came meanwhile
    set({
      source: { path: source, status: result.source },
      dest: { path: dest, status: result.dest },
      checking: false,
    });
  }

  return {
    choose: (role: FolderRole, path: string) =>
      use({ source: now.source.path, dest: now.dest.path, [role]: path }),
    /** The remembered folders; one picked meanwhile counts more. */
    restore: (saved: FolderPaths) =>
      use({ source: now.source.path ?? saved.source, dest: now.dest.path ?? saved.dest }),
    /** The folders to scan now, or null while they can't be used. */
    ready: () => scanFolders(now),
  };
}

/** The folders a scan can start with, or null. */
export function scanFolders({ source, dest, checking }: Folders): { source: string; dest: string } | null {
  if (checking || !source.path || !dest.path || !canScan(source.status, dest.status)) return null;
  return { source: source.path, dest: dest.path };
}
