import { invoke } from "@tauri-apps/api/core";
import { ask, message } from "@tauri-apps/plugin-dialog";

/** More photos than this at once: ask first. */
export const EDITOR_ASK_ABOVE = 20;

interface EditorReport {
  opened: number;
  /** Not in the archive yet (or not on this disk): left out. */
  notCopied: number;
}

/** The chosen editor program, or null for the system's default. */
export async function editorProgram(): Promise<string | null> {
  return invoke<string | null>("editor_program");
}

/** Choose the program in a native dialog; null when cancelled. */
export async function pickEditor(): Promise<string | null> {
  return invoke<string | null>("editor_pick");
}

/** Back to the system's default program. */
export async function resetEditor(): Promise<void> {
  await invoke("editor_reset");
}

export interface EditorWords {
  confirm: (n: number) => string;
  notCopied: (n: number, opened: number) => string;
}

/** Open photos (by hash; none: not hashed, so not copied) in the editor:
 * the ARW in the archive when it was copied, otherwise the JPG. */
export async function openInEditor(hashes: (string | undefined)[], words: EditorWords): Promise<void> {
  const known = hashes.filter((h): h is string => !!h);
  if (!hashes.length) return;
  if (known.length > EDITOR_ASK_ABOVE && !(await ask(words.confirm(known.length), { title: "fotocull" }))) return;
  try {
    const r = known.length
      ? await invoke<EditorReport>("open_in_editor", { hashes: known })
      : { opened: 0, notCopied: 0 };
    const notCopied = r.notCopied + hashes.length - known.length;
    if (notCopied > 0) await message(words.notCopied(notCopied, r.opened), { title: "fotocull" });
  } catch (e) {
    await message(String(e), { title: "fotocull", kind: "error" });
  }
}
