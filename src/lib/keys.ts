/** Input types that don't take typed text: shortcuts keep working on them. */
const NON_TEXT_INPUTS = new Set([
  "checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image",
]);

/**
 * Whether a key event goes to a field the user types into. Shortcuts are
 * suspended there; a checkbox (the ARW toggle) is not such a field.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  // An open dialog (settings) takes every key; the review behind it doesn't.
  if (target.closest("dialog[open]")) return true;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(target.type);
  return false;
}
