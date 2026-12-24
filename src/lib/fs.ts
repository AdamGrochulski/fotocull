import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { DirStatus, FolderRole } from "../types/fs";

/**
 * Open the native directory picker dialog.
 * Returns the path, or null if the user cancelled.
 */
export async function pickDirectory(title: string): Promise<string | null> {
  const selected = await open({ directory: true, multiple: false, title });
  // open() returns string | string[] | null; with multiple:false it's string | null.
  return typeof selected === "string" ? selected : null;
}

/**
 * Validate the folders via the backend (exists / is dir / readable / writable).
 * Writing is tested only in a destination that can be used with the source:
 * the test creates a file, and the source card must never be written to. So
 * both are checked whenever one changes.
 */
export async function checkFolders(
  source: string | null,
  dest: string | null,
): Promise<Record<FolderRole, DirStatus | null>> {
  const check = (path: string | null, from: string | null) =>
    path ? invoke<DirStatus>("check_dir", { path, source: from }) : null;
  const [s, d] = await Promise.all([check(source, null), check(dest, source)]);
  return { source: s, dest: d };
}

/** Whether `saveCsv` failed because the place picked is on the source card. */
export function isOnSource(err: unknown): boolean {
  return String(err) === "on source";
}

/** Save a CSV where the person picks (a save dialog); the path, or null
 * when cancelled. */
export async function saveCsv(fileName: string, contents: string): Promise<string | null> {
  return invoke<string | null>("save_csv", { fileName, contents });
}

/** Open the destination folder of this session (or its `export/` or
 * `retouched/`) in the OS file manager. */
export async function openDestFolder(sub?: "export" | "retouched"): Promise<void> {
  return invoke("open_dest_folder", { sub });
}
