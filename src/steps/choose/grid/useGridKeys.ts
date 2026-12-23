import { useT } from "../../../i18n";
import { digitOf, DIGITS, hintOnly, releaseFocus, SHIFT_DIGITS, type Binding } from "../../../lib/keys";
import { useKeymap } from "../../../shell/keymap";
import { openEventDialog } from "../../../state/eventDialog";
import { useExportJob } from "../../../state/exportJob";
import { stopCountingFaces, useFaceJob } from "../../../state/faces";
import type { RowMove } from "../../../ui/PhotoRows";
import type { GridActions } from "./useGridActions";
import type { GridState } from "./useGrid";

/** The grid's keys, the list of shortcuts and the entries of the "..." menu.
 * The arrows move here, so they decide nothing in either key style. */
export function useGridKeys(grid: GridState, actions: GridActions) {
  const t = useT();
  const tk = t.grid.keys;
  const te = t.event;
  const { app, targets, items, item, at } = grid;
  const faces = useFaceJob();
  const exporting = useExportJob();

  const move = (dir: RowMove) => (e: KeyboardEvent) => {
    const rows = grid.rows.current;
    if (!rows || at < 0) return false;
    releaseFocus(); // Enter is for this photo now
    const to = rows.move(at, dir);
    grid.pick(to, e.shiftKey ? "range" : "only");
    rows.scrollTo(to);
  };
  const moves: Record<string, RowMove> = {
    ArrowRight: "right",
    ArrowLeft: "left",
    ArrowDown: "down",
    ArrowUp: "up",
    PageDown: "pageDown",
    PageUp: "pageUp",
    Home: "first",
    End: "last",
  };
  const canCopy = app.pendingCopies > 0 && app.copyStage !== "copying";

  const keymap: Binding[] = [
    { keys: ["A", "Space"], run: actions.keep, hint: { label: tk.keep, keys: ["A", "Space"] } },
    { keys: ["X", "Delete"], run: actions.reject, hint: { label: tk.reject, keys: ["X", "Delete"] } },
    { keys: ["U", "Backspace", "Mod+Z"], run: grid.undo, hint: { label: t.grid.undo } },
    ...Object.entries(moves).map(([key, dir]): Binding => ({ keys: [key], run: move(dir), repeat: true })),
    hintOnly(tk.move, ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]),
    { keys: ["Enter", "G"], run: actions.open, hint: { label: tk.open, keys: ["Enter", "G"] } },
    {
      keys: ["Escape"],
      run: () => (grid.selected.length > 0 ? grid.unselect() : actions.open()),
      hint: { label: tk.unselect },
    },
    hintOnly(tk.selectMove, ["Shift"]),
    hintOnly(tk.clickSelect, ["Shift", "Ctrl"]),
    { keys: ["Mod+A"], run: () => grid.mark(items.flatMap((it) => it.frames)), hint: { label: tk.selectAll }, menu: { disabled: items.length === 0 } },
    { keys: ["N"], run: actions.name, hint: { label: tk.name }, menu: { disabled: grid.can.open.length === 0 } },
    { keys: ["K"], run: actions.category, hint: { label: tk.category }, menu: { disabled: targets.length === 0 } },
    {
      keys: [...DIGITS, ...SHIFT_DIGITS],
      run: (e) => app.toggleLabelKey(targets, digitOf(e) ?? 0),
      hint: { label: te.keys.categories, keys: ["1-9"] },
    },
    { keys: ["Shift+0"], run: () => app.resetLabels(targets), hint: { label: te.keys.resetAuto }, menu: { disabled: targets.length === 0 } },
    { keys: ["C"], run: actions.compare, hint: { label: tk.compare }, menu: { disabled: !actions.canCompare } },
    {
      keys: ["0"],
      run: actions.clear,
      hint: { label: grid.can.restorable.length > 0 ? tk.restore : tk.clear },
      menu: { disabled: !actions.canClear },
    },
    { keys: ["R"], run: actions.raw, hint: { label: grid.can.noRaw.length > 0 ? tk.addRaw : tk.raw } },
    {
      keys: ["S"],
      run: () => (grid.stack && item?.burst ? grid.toggleBurst(item.burst.first) : false),
      hint: { label: tk.burst },
      menu: { disabled: !grid.stack || !item?.burst },
    },
    { keys: ["O"], run: actions.edit, hint: { label: t.review.editor.key }, menu: { disabled: targets.length === 0 } },
    {
      keys: ["Y"],
      run: (e) => {
        if (actions.suggested.length === 0) return false;
        if (e.shiftKey) actions.dismissGroup();
        else actions.acceptGroup();
      },
      hint: { label: te.faces.keyAccept },
      ...(actions.suggested.length > 0 && { menu: {} }),
    },
    {
      keys: [],
      run: actions.dismissGroup,
      hint: { label: te.faces.keyDismiss, keys: ["Shift+Y"] },
      ...(actions.suggested.length > 0 && { menu: {} }),
    },
    { keys: [], run: () => void app.copyNow(), hint: { label: tk.copyNow(app.pendingCopies) }, menu: { disabled: !canCopy } },
    ...(faces.kind === "running" && faces.total > 0
      ? [{ keys: [], run: stopCountingFaces, hint: { label: tk.stopFaces(faces.done, faces.total) }, menu: {} }]
      : []),
    ...(exporting.kind === "running"
      ? [
          {
            keys: [],
            run: () => openEventDialog("export"),
            hint: { label: tk.exporting(exporting.progress?.done ?? 0, exporting.progress?.total ?? 0) },
            menu: {},
          },
        ]
      : []),
  ];
  useKeymap(keymap, t.shell.keymaps.grid);
}
