import { convertFileSrc } from "@tauri-apps/api/core";

/**
 * Turn a file path into an asset-protocol URL usable as a <video> src.
 * Streams from disk (range requests) — never loads the whole clip into memory.
 */
export function videoSrc(path: string): string {
  return convertFileSrc(path);
}
