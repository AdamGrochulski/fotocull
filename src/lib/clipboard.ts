import { invoke } from "@tauri-apps/api/core";

/** Put text on the system clipboard (through the backend, which works in
 * every webview). */
export async function copyText(text: string): Promise<void> {
  await invoke("copy_text", { text });
}
