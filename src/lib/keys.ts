/** Input types that don't take typed text: shortcuts keep working on them. */
const NON_TEXT_INPUTS = new Set([
  "checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image",
]);

/**
 * Whether a key event goes to a field the user types into. Shortcuts are
 * suspended there; a checkbox (the ARW toggle) is not such a field.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  // An open dialog (settings) takes every key; the review behind it doesn't.
  if (target.closest("dialog[open]")) return true;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(target.type);
  return false;
}

/**
 * A key press as keymaps name it: "A", "Space", "ArrowRight", "[", "Mod+Z".
 * Mod is Ctrl, or Cmd on a Mac. Shift is left out: it already shapes the key
 * ("?" or "+"), and the few bindings that care read `e.shiftKey`.
 */
export function combo(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey">): string {
  let key = e.key;
  if (key === " ") key = "Space";
  else if (key.length === 1) key = key.toUpperCase();
  return (e.altKey ? "Alt+" : "") + (e.ctrlKey || e.metaKey ? "Mod+" : "") + key;
}

/** One shortcut of a view. The same table handles the keys and draws the legend. */
export interface Binding {
  /** Combos as `combo()` names them. */
  keys: string[];
  /** Return false to leave the key to the browser (it isn't handled then). */
  run: (e: KeyboardEvent) => void | false;
  /** Runs again while the key is held (moving, zooming). Off by default: a
   * held key must not sweep decisions through a dozen photos. */
  repeat?: boolean;
  /** In the legend: on the main line, or behind "? more". */
  hint?: { label: string; keys?: string[]; more?: boolean };
}

/** The binding a key press runs, if any. */
export function findBinding(bindings: Binding[], e: KeyboardEvent): Binding | undefined {
  const c = combo(e);
  return bindings.find((b) => b.keys.includes(c));
}

/** Handle a key press with a keymap. Returns whether it was taken. */
export function runKeymap(bindings: Binding[], e: KeyboardEvent): boolean {
  if (isTypingTarget(e.target)) return false;
  const b = findBinding(bindings, e);
  if (!b) return false;
  if (e.repeat && !b.repeat) {
    e.preventDefault();
    return true;
  }
  if (b.run(e) === false) return false;
  e.preventDefault();
  return true;
}

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

const KEY_NAMES: Record<string, string> = {
  ArrowRight: "→",
  ArrowLeft: "←",
  ArrowUp: "↑",
  ArrowDown: "↓",
  Delete: "Del",
  Escape: "Esc",
  "-": "−",
};

/** How a combo is written in the legend: "Ctrl+Z" (or "⌘Z"), "→", "Del". */
export function keyLabel(k: string): string {
  const [, alt, mod, key] = /^(Alt\+)?(Mod\+)?(.+)$/.exec(k) ?? ["", "", "", k];
  const prefix = (alt ? (isMac ? "⌥" : "Alt+") : "") + (mod ? (isMac ? "⌘" : "Ctrl+") : "");
  return prefix + (KEY_NAMES[key] ?? key);
}

/** A legend entry with no key of its own (another name for a bound key, or a
 * mouse hint). */
export function hintOnly(label: string, keys: string[], more = true): Binding {
  return { keys: [], run: () => {}, hint: { label, keys, more } };
}
