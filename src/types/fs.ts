/** Directory status returned by the Rust backend (command `check_dir`). */
export interface DirStatus {
  exists: boolean;
  isDir: boolean;
  readable: boolean;
  /** Null when not tested: the source, or a destination without a source yet. */
  writable: boolean | null;
  /** The destination is the source, inside it or around it. */
  overlaps: boolean;
}

/** Role of the folder being picked. */
export type FolderRole = "source" | "dest";
