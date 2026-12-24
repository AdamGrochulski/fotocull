import type { IconName } from "../components/Icon";

/** Input types that don't take typed text: shortcuts keep working on them. */
const NON_TEXT_INPUTS = new Set([
  "checkbox", "radio", "button", "submit", "reset", "color", "file", "image",
]);

/**
 * Whether a key event goes to a field the user types into. Shortcuts are
 * suspended there; a checkbox (the ARW toggle) is not such a field. A slider
 * is: its arrow keys move it, not the review.
 */
function isTypingTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(target.type);
  return false;
}

/** Controls that Space or Enter press while they have the focus. */
const CONTROLS = 'button, a[href], summary, input[type="checkbox"], input[type="radio"]';

function isControl(target: EventTarget | null): boolean {
  return typeof HTMLElement !== "undefined" && target instanceof HTMLElement && target.matches(CONTROLS);
}

/**
 * Whether shortcuts leave this key press alone: something handled it already,
 * it is typed into a field, or a modal window is open. The modal has every
 * key wherever the focus is: it falls to the page when the focused element
 * goes away or plain text is clicked.
 */
export function shortcutsOff(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || isTypingTarget(e.target)) return true;
  return typeof document !== "undefined" && document.querySelector("dialog[open]") !== null;
}

/** Elements Tab has reached since the last pointer press. */
let reached = new WeakSet<EventTarget>();
/** The last input was Tab, so a focus change now is its doing. */
let tabbing = false;
let enterDown = false;
/** The control that took the last Space or Enter. */
let pressed: HTMLElement | null = null;

/**
 * Follow how controls get the focus. Space and Enter belong to a control only
 * when Tab reached it with no pointer press since; otherwise they are the
 * view's. Whether a click leaves the focus on a control, and when, differs
 * between webviews, so the focus alone doesn't tell. Returns the function
 * that stops it.
 */
export function watchFocus(): () => void {
  const onPointer = () => {
    reached = new WeakSet();
    tabbing = false;
    pressed = null;
  };
  const onKey = (e: KeyboardEvent) => {
    tabbing = e.key === "Tab";
    if (e.key === "Enter") enterDown = true;
  };
  const onKeyUp = (e: KeyboardEvent) => void (e.key === "Enter" && (enterDown = false));
  // Let go in another window, it is never told here.
  const onBlur = () => void (enterDown = false);
  const onFocus = (e: FocusEvent) => void (tabbing && e.target && reached.add(e.target));
  document.addEventListener("pointerdown", onPointer, true);
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("keyup", onKeyUp, true);
  document.addEventListener("focusin", onFocus, true);
  window.addEventListener("blur", onBlur);
  return () => {
    document.removeEventListener("pointerdown", onPointer, true);
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("keyup", onKeyUp, true);
    document.removeEventListener("focusin", onFocus, true);
    window.removeEventListener("blur", onBlur);
  };
}

/** In a focus handler: whether Tab moved the focus, not a closing window or
 * the app coming to the front, which give it back to where it was. */
export function focusByTab(): boolean {
  return tabbing;
}

/** Whether Enter is held down now. */
export function enterIsDown(): boolean {
  return enterDown;
}

/** Whether Tab goes on from here to the next control, as everywhere: the focus
 * is on a control Tab reached, or in an open menu. Otherwise (nothing focused,
 * or a control only clicked) a view may use the key. */
export function tabMovesOn(target: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  return reached.has(target) || target.closest('[role="menu"]') !== null;
}

/** Leave the focused control: the keys now move through the view. */
export function releaseFocus() {
  (document.activeElement as HTMLElement | null)?.blur();
}

/** The control just pressed went away or got disabled. */
function pressedGone(): boolean {
  return pressed !== null && (!pressed.isConnected || pressed.matches(":disabled"));
}

/** If the view changed under a control pressed with the keyboard, focus this
 * one, so that pressing on doesn't run the new view's shortcut. */
export function focusInstead(el: HTMLElement | null) {
  if (!el || !pressedGone()) return;
  pressed = null;
  reached.add(el);
  el.focus();
}

/**
 * Settle who gets Space or Enter. True: not the view. A control Tab reached
 * takes it; one press after such a control is gone does nothing, as it was
 * likely meant for it.
 */
function controlTakes(e: KeyboardEvent): boolean {
  const onControl = isControl(e.target);
  if (onControl && reached.has(e.target!)) {
    // Held Enter would press the button again and again.
    if (e.repeat) e.preventDefault();
    else pressed = e.target as HTMLElement;
    return true;
  }
  const gone = pressedGone();
  // Prevented on key down, Space doesn't click on key up either.
  if (gone || onControl) e.preventDefault();
  if (!e.repeat) pressed = null;
  return gone;
}

/**
 * A key press as keymaps name it: "A", "Space", "ArrowRight", "[", "Mod+Z".
 * Mod is Ctrl, or Cmd on a Mac. Shift is left out: it already shapes the key
 * ("?" or "+"), and the few bindings that care read `e.shiftKey`. Except with
 * a digit of the top row: Shift+1 is "Shift+1" on every layout (the key would
 * be "!" on a Polish or US one), taken from `e.code`.
 */
export function combo(
  e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey"> & Partial<Pick<KeyboardEvent, "code" | "shiftKey">>,
): string {
  let key = e.key;
  const digit = /^Digit(\d)$/.exec(e.code ?? "");
  if (e.shiftKey && digit) key = `Shift+${digit[1]}`;
  else if (key === " ") key = "Space";
  else if (key.length === 1) key = key.toUpperCase();
  return (e.altKey ? "Alt+" : "") + (e.ctrlKey || e.metaKey ? "Mod+" : "") + key;
}

/** The digit 0-9 of a key press, from the top row (also with Shift) or as typed. */
export function digitOf(e: Pick<KeyboardEvent, "key"> & Partial<Pick<KeyboardEvent, "code">>): number | undefined {
  const m = /^Digit(\d)$/.exec(e.code ?? "") ?? /^(\d)$/.exec(e.key);
  return m ? Number(m[1]) : undefined;
}

/** Shift+1 .. Shift+9, as `combo()` names them. */
export const SHIFT_DIGITS = Array.from({ length: 9 }, (_, i) => `Shift+${i + 1}`);
/** 1 .. 9. */
export const DIGITS = Array.from({ length: 9 }, (_, i) => `${i + 1}`);

export type BindingGroup = "view" | "photo";

/** One shortcut of a view. The same table handles the keys, draws the list of
 * shortcuts and fills the "..." menu, so a key is written once. */
export interface Binding {
  /** Combos as `combo()` names them; the first is the one shown in menus and
   * on buttons. Empty for a menu entry without a key. */
  keys: string[];
  /** Return false to leave the key to the browser (it isn't handled then). */
  run: (e: KeyboardEvent) => void | false;
  /** Runs again while the key is held (moving, zooming). Off by default: a
   * held key must not sweep decisions through a dozen photos. */
  repeat?: boolean;
  /** In the list of shortcuts, and its name in the menu. `keys` replaces what
   * is shown when listing every one is too much ("Shift+1-9"). */
  hint?: { label: string; keys?: string[] };
  /** Which part of the menu and of the list of shortcuts it is in; without
   * one it is a decision or a move, listed first. */
  group?: BindingGroup;
  /** Also in the "..." menu (needs a hint). `checked` makes it a toggle. */
  menu?: { checked?: boolean; disabled?: boolean; icon?: IconName };
}

/** The binding a key press runs, if any. */
export function findBinding(bindings: Binding[], e: KeyboardEvent): Binding | undefined {
  const c = combo(e);
  return bindings.find((b) => b.keys.includes(c));
}

/** Handle a key press with a keymap. Returns whether it was taken. */
export function runKeymap(bindings: Binding[], e: KeyboardEvent): boolean {
  if (shortcutsOff(e)) return false;
  // Focused by a click: let go, or the webview now outlines a button that
  // Space and Enter don't press.
  if (isControl(e.target) && !reached.has(e.target!) && e.key !== "Tab") releaseFocus();
  if (e.key === " " || e.key === "Enter") {
    if (controlTakes(e)) return false;
  } else pressed = null;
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

/** How a combo is written: "Ctrl+Z" (or "⌘Z"), "→", "Del",
 * "Shift+1" (or "⇧1"). */
export function keyLabel(k: string): string {
  const [, alt, mod, shift, key] = /^(Alt\+)?(Mod\+)?(Shift\+)?(.+)$/.exec(k) ?? ["", "", "", "", k];
  const prefix =
    (alt ? (isMac ? "⌥" : "Alt+") : "") + (mod ? (isMac ? "⌘" : "Ctrl+") : "") + (shift ? (isMac ? "⇧" : "Shift+") : "");
  return prefix + (KEY_NAMES[key] ?? key);
}

/** An entry of the list with no key of its own (a bound key with Shift, or a
 * mouse hint). */
export function hintOnly(label: string, keys: string[], group?: BindingGroup): Binding {
  return { keys: [], run: () => {}, hint: { label, keys }, group };
}
