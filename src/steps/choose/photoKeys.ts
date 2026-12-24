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
  hasFaces: boolean;
  hasCategories: boolean;
  /** There is a copy for the editor to open. */
  copied: boolean;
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

/** One table for the keys, the "..." menu and the list of shortcuts, both in
 * this order. The menu leaves out what has a button here or can't be used. */
export function photoKeys(a: PhotoActions, t: (typeof dicts)["en"]): Binding[] {
  const k = t.choose.keys;
  const te = t.event;
  const ta = t.actions;
  const withJpg = <M>(menu: M) => (a.hasJpg ? menu : undefined);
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

    { keys: ["G"], run: () => (a.picking ? false : a.grid()), hint: { label: ta.grid }, group: "view" },
    { keys: ["P"], run: a.peaking, hint: { label: ta.focus }, group: "view" },
    { keys: ["H"], run: a.histogram, hint: { label: k.histogram }, group: "view", menu: withJpg({ checked: a.on.histogram }) },
    { keys: ["J"], run: a.clipping, hint: { label: k.clipping }, group: "view", menu: withJpg({ checked: a.on.clipping }) },
    {
      keys: ["B"],
      run: a.faces,
      hint: { label: te.faces.keyBoxes },
      group: "view",
      menu: a.hasFaces ? { checked: a.on.faces } : undefined,
    },
    { keys: ["L"], run: a.zoomLock, hint: { label: k.lockZoom }, group: "view", menu: { checked: a.on.zoomLock } },
    // By mouse a double click and the wheel.
    { keys: ["1"], run: a.actual, hint: { label: k.actual }, group: "view" },
    { keys: ["F"], run: a.fit, hint: { label: k.fit }, group: "view" },
    { keys: ["+", "="], run: a.zoomIn, repeat: true, hint: { label: k.zoom, keys: ["+", "-"] }, group: "view" },
    { keys: ["-", "_"], run: a.zoomOut, repeat: true },
    { keys: ["\\"], run: a.before, hint: { label: te.adjust.keyBefore }, group: "view" },
    {
      keys: ["Tab"],
      // Shift+Tab always goes to the controls, and Tab goes on among them.
      run: (e) => {
        if (!a.solo && (a.picking || e.shiftKey || tabMovesOn(e.target))) return false;
        a.setSolo(!a.solo);
      },
      hint: { label: k.solo },
      group: "view",
      menu: a.picking ? undefined : { checked: a.solo },
    },
    hintOnly(k.toControls, ["Shift+Tab"], "view"),

    {
      keys: ["C"],
      run: () => (a.picking ? a.openCompare() : a.pick()),
      hint: { label: ta.compare },
      group: "photo",
      menu: a.picking ? undefined : {},
    },
    {
      keys: ["D"],
      run: () => (a.hasJpg ? a.correction() : false),
      hint: { label: te.adjust.key },
      group: "photo",
      menu: withJpg({ checked: a.on.correction }),
    },
    { keys: ["R"], run: a.raw, hint: { label: ta.raw }, group: "photo" },
    { keys: ["N"], run: a.rename, hint: { label: ta.name }, group: "photo" },
    // Its categories, once it has some, lead there from the bar.
    { keys: ["K"], run: a.categories, hint: { label: ta.category }, group: "photo", menu: a.hasCategories ? undefined : {} },
    {
      keys: SHIFT_DIGITS,
      run: (e) => a.category(digitOf(e) ?? 0),
      hint: { label: te.keys.categories, keys: ["Shift+1-9"] },
      group: "photo",
    },
    {
      keys: ["Shift+0"],
      run: a.resetLabels,
      hint: { label: te.keys.resetAuto },
      group: "photo",
      menu: a.canResetLabels ? {} : undefined,
    },
    {
      keys: ["Y"],
      run: (e) => (a.groupSuggested ? a.group(!e.shiftKey) : false),
      hint: { label: te.faces.keyAccept },
      group: "photo",
    },
    hintOnly(te.faces.keyDismiss, ["Shift+Y"], "photo"),
    { keys: ["T"], run: a.clock, hint: { label: te.clock.key }, group: "photo", menu: {} },
    { keys: ["O"], run: a.editor, hint: { label: t.review.editor.key }, group: "photo", menu: a.copied ? {} : undefined },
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
