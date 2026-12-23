import { dicts } from "../../i18n";
import type { DecideKeys } from "../../lib/keyStyle";
import { digitOf, hintOnly, releaseFocus, SHIFT_DIGITS, tabMovesOn, type Binding } from "../../lib/keys";

/** What the keys of the single view do, and what is on now. */
export interface PhotoActions {
  keys: DecideKeys;
  /** Choosing photos to compare: the decision keys rest, but for Space. */
  picking: boolean;
  solo: boolean;
  hasJpg: boolean;
  inBurst: boolean;
  on: { histogram: boolean; clipping: boolean; zoomLock: boolean; correction: boolean; faces: boolean };
  /** Its categories were changed by hand, so the clock's can come back. */
  canResetLabels: boolean;
  groupSuggested: boolean;
  keep: () => void;
  reject: () => void;
  keepOnly: () => void;
  clear: () => void;
  previous: () => void;
  next: () => void;
  undo: () => void;
  grid: () => void;
  raw: () => void;
  rename: () => void;
  pick: () => void;
  /** Add this photo to those to compare, or take it out. */
  togglePick: () => void;
  openCompare: () => void;
  cancelPick: () => void;
  setSolo: (on: boolean) => void;
  peaking: () => void;
  clipping: () => void;
  histogram: () => void;
  correction: () => void;
  before: () => void;
  actual: () => void;
  fit: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  zoomLock: () => void;
  category: (key: number) => void;
  categories: () => void;
  resetLabels: () => void;
  group: (yes: boolean) => void;
  faces: () => void;
  clock: () => void;
  editor: () => void;
}

/** One table for the keys, the "..." menu (in this order) and the list of
 * shortcuts. */
export function photoKeys(a: PhotoActions, t: (typeof dicts)["en"]): Binding[] {
  const k = t.choose.keys;
  const te = t.event;
  const ta = t.actions;
  /** Not while frames are picked. */
  const deciding = (run: () => void) => () => (a.picking ? false : run());
  return [
    {
      keys: a.keys.keep,
      run: (e) => (!a.picking ? a.keep() : e.key === " " ? a.togglePick() : false),
      hint: { label: ta.keep },
    },
    { keys: a.keys.reject, run: deciding(a.reject), hint: { label: ta.reject } },
    { keys: a.keys.next, run: a.next, repeat: true, hint: { label: k.next } },
    { keys: a.keys.previous, run: a.previous, repeat: true, hint: { label: k.previous } },
    {
      keys: ["Enter"],
      run: () => (a.picking ? a.openCompare() : a.inBurst ? a.keepOnly() : false),
      hint: { label: k.keepOnly },
    },
    { keys: ["U", "Backspace", "Mod+Z"], run: a.undo, hint: { label: ta.undo } },
    { keys: ["0"], run: deciding(a.clear), hint: { label: ta.clear } },
    { keys: ["R"], run: a.raw, hint: { label: ta.raw } },
    { keys: ["N"], run: a.rename, hint: { label: ta.name } },
    { keys: ["G"], run: () => (a.picking ? false : a.grid()), hint: { label: ta.grid } },
    { keys: ["P"], run: a.peaking, hint: { label: ta.focus } },
    { keys: ["C"], run: () => (a.picking ? a.openCompare() : a.pick()), hint: { label: ta.compare }, menu: { icon: "compare" } },
    { keys: ["H"], run: a.histogram, hint: { label: k.histogram }, menu: { checked: a.on.histogram, disabled: !a.hasJpg } },
    { keys: ["J"], run: a.clipping, hint: { label: k.clipping }, menu: { checked: a.on.clipping, disabled: !a.hasJpg } },
    { keys: ["1"], run: a.actual, hint: { label: k.actual }, menu: { disabled: !a.hasJpg } },
    { keys: ["F"], run: a.fit, hint: { label: k.fit } },
    { keys: ["+", "="], run: a.zoomIn, repeat: true, hint: { label: k.zoom, keys: ["+", "-"] } },
    { keys: ["-", "_"], run: a.zoomOut, repeat: true },
    { keys: ["L"], run: a.zoomLock, hint: { label: k.lockZoom }, menu: { checked: a.on.zoomLock } },
    {
      keys: ["D"],
      run: () => (a.hasJpg ? a.correction() : false),
      hint: { label: te.adjust.key },
      menu: { checked: a.on.correction, disabled: !a.hasJpg },
    },
    { keys: ["\\"], run: a.before, hint: { label: te.adjust.keyBefore } },
    { keys: ["K"], run: a.categories, hint: { label: ta.category }, menu: {} },
    {
      keys: SHIFT_DIGITS,
      run: (e) => a.category(digitOf(e) ?? 0),
      hint: { label: te.keys.categories, keys: ["Shift+1-9"] },
    },
    { keys: ["Shift+0"], run: a.resetLabels, hint: { label: te.keys.resetAuto }, menu: a.canResetLabels ? {} : undefined },
    {
      keys: ["Y"],
      run: (e) => (a.groupSuggested ? a.group(!e.shiftKey) : false),
      hint: { label: te.faces.keyAccept },
    },
    hintOnly(te.faces.keyDismiss, ["Shift+Y"]),
    { keys: ["B"], run: a.faces, hint: { label: te.faces.keyBoxes }, menu: { checked: a.on.faces, disabled: !a.hasJpg } },
    { keys: ["T"], run: a.clock, hint: { label: te.clock.key }, menu: {} },
    { keys: ["O"], run: a.editor, hint: { label: t.review.editor.key }, menu: { icon: "external" } },
    {
      keys: ["Tab"],
      // Shift+Tab always goes to the controls, and Tab goes on among them.
      run: (e) => {
        if (!a.solo && (a.picking || e.shiftKey || tabMovesOn(e.target))) return false;
        a.setSolo(!a.solo);
      },
      hint: { label: k.solo },
      menu: {},
    },
    hintOnly(k.toControls, ["Shift+Tab"]),
    {
      keys: ["Escape"],
      run: (e) => {
        if (a.solo) a.setSolo(false);
        else if (a.picking) a.cancelPick();
        else if (tabMovesOn(e.target)) releaseFocus();
        else return false;
      },
    },
  ];
}
