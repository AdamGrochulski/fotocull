import { useT } from "../../../i18n";
import { digitOf, DIGITS, hintOnly, releaseFocus, SHIFT_DIGITS, type Binding } from "../../../lib/keys";
import { useKeymap } from "../../../shell/keymap";
import { stopCountingFaces, useFaceJob } from "../../../state/faces";
import { ROW_KEYS, type RowMove } from "../../../ui/PhotoRows";
import { resetAutoPatch } from "../../../lib/labels";
import { inArchive } from "./model";
import type { GridActions } from "./useGridActions";
import type { GridState } from "./useGrid";

/** The grid's keys, the list of shortcuts and the entries of the "..." menu.
 * The arrows move here, so they decide nothing in either key style. */
export function useGridKeys(grid: GridState, actions: GridActions) {
  const t = useT();
  const tk = t.grid.keys;
  const te = t.event;
  const ta = t.actions;
  const { app, targets, items, item, at } = grid;
  const faces = useFaceJob();

  const move = (dir: RowMove) => (e: KeyboardEvent) => {
    const rows = grid.rows.current;
    if (!rows || at < 0) return false;
    releaseFocus(); // Enter is for this photo now
    const to = rows.move(at, dir);
    grid.pick(to, e.shiftKey ? "range" : "only");
    rows.scrollTo(to);
  };
  const canCopy = app.pendingCopies > 0 && app.copyStage !== "copying";

  // What the bar has buttons for isn't in the menu too.
  const many = grid.selected.length > 0;
  const suggested = actions.suggested.length > 0 && grid.category !== "suggested" ? {} : undefined;
  const { labels, event } = app;
  const canReset = targets.some((i) => {
    const own = labels[app.photos[i]?.hash ?? ""];
    return !!own && Object.keys(resetAutoPatch(own, event.categories)).length > 0;
  });

  const keymap: Binding[] = [
    { keys: ["A", "Space"], run: actions.keep, hint: { label: ta.keep, keys: ["A", "Space"] } },
    { keys: ["X", "Delete"], run: actions.reject, hint: { label: ta.reject, keys: ["X", "Delete"] } },
    { keys: ["U", "Backspace", "Mod+Z"], run: grid.undo, hint: { label: ta.undo } },
    {
      keys: ["0"],
      run: actions.clear,
      hint: { label: grid.can.restorable.length > 0 ? ta.restore : ta.clear },
      menu: actions.canClear && grid.can.restorable.length === 0 ? {} : undefined,
    },
    ...Object.entries(ROW_KEYS).map(([key, dir]): Binding => ({ keys: [key], run: move(dir), repeat: true })),
    hintOnly(tk.move, ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]),
    hintOnly(tk.selectMove, ["Shift"]),
    hintOnly(tk.clickSelect, ["Shift", "Ctrl"]),
    {
      keys: ["Mod+A"],
      run: () => grid.mark(items.flatMap((it) => it.frames)),
      hint: { label: tk.selectAll },
      menu: items.length > 0 ? {} : undefined,
    },
    {
      keys: ["Escape"],
      run: () => (many ? grid.unselect() : actions.open()),
      hint: { label: tk.unselect },
    },
    { keys: [], run: () => void app.copyNow(), hint: { label: tk.copyNow(app.pendingCopies) }, menu: canCopy ? {} : undefined },
    ...(faces.kind === "running" && faces.total > 0
      ? [{ keys: [], run: stopCountingFaces, hint: { label: tk.stopFaces(faces.done, faces.total) }, menu: {} }]
      : []),

    { keys: ["Enter", "G"], run: actions.open, hint: { label: tk.open, keys: ["Enter", "G"] }, group: "view" },
    {
      keys: ["S"],
      run: () => (grid.stack && item?.burst ? grid.toggleBurst(item.burst.first) : false),
      hint: { label: tk.burst },
      group: "view",
    },

    {
      keys: ["C"],
      run: actions.compare,
      hint: { label: ta.compare },
      group: "photo",
      menu: many && actions.canCompare ? undefined : { disabled: !actions.canCompare },
    },
    { keys: ["R"], run: actions.raw, hint: { label: grid.can.noRaw.length > 0 ? ta.addRaw : ta.raw }, group: "photo" },
    { keys: ["N"], run: actions.name, hint: { label: ta.name }, group: "photo" },
    { keys: ["K"], run: actions.category, hint: { label: ta.category }, group: "photo", menu: many || targets.length === 0 ? undefined : {} },
    {
      keys: [...DIGITS, ...SHIFT_DIGITS],
      run: (e) => app.toggleLabelKey(targets, digitOf(e) ?? 0),
      hint: { label: te.keys.categories, keys: ["1-9"] },
      group: "photo",
    },
    {
      keys: ["Shift+0"],
      run: () => app.resetLabels(targets),
      hint: { label: te.keys.resetAuto },
      group: "photo",
      menu: canReset ? {} : undefined,
    },
    {
      keys: ["Y"],
      run: (e) => {
        if (actions.suggested.length === 0) return false;
        if (e.shiftKey) actions.dismissGroup();
        else actions.acceptGroup();
      },
      hint: { label: te.faces.keyAccept },
      group: "photo",
      menu: suggested,
    },
    {
      keys: [],
      run: actions.dismissGroup,
      hint: { label: te.faces.keyDismiss, keys: ["Shift+Y"] },
      group: "photo",
      menu: suggested,
    },
    {
      keys: ["O"],
      run: actions.edit,
      hint: { label: t.review.editor.key },
      group: "photo",
      menu: targets.some((i) => inArchive(grid.statuses[i])) ? {} : undefined,
    },
  ];
  useKeymap(keymap, t.shell.keymaps.grid);
}
