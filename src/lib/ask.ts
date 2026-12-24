import { ask } from "@tauri-apps/plugin-dialog";

/** A question with "no" as the way out: closing it changes nothing. */
export function askFirst(message: string, okLabel: string, cancelLabel: string): Promise<boolean> {
  return ask(message, { title: "fotocull", kind: "warning", okLabel, cancelLabel });
}
