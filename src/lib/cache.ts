import { invoke } from "@tauri-apps/api/core";

/** Bytes the preview cache takes on disk. */
export async function cacheSize(): Promise<number> {
  return invoke<number>("cache_size");
}

/** Empty the preview cache (only when no photos are on screen). */
export async function clearCache(): Promise<void> {
  await invoke("clear_cache");
}
