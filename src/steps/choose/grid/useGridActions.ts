import { useState } from "react";
import { useT } from "../../../i18n";
import { openInEditor } from "../../../lib/editor";
import { COMPARE_MAX } from "../../../state/appStore";
import { attrsFor } from "../../../state/decisions";
import type { GridState } from "./useGrid";

/** What the keys, the bottom bar and the menu do to the selection, or without
 * one to the current photo or burst. */
export function useGridActions(grid: GridState) {
  const t = useT();
  const { app, targets, can, settings, current } = grid;
  const [naming, setNaming] = useState(false);
  /** The photos the category list is open for. A label can hide them from the
   * grid, which must not turn it to others. */
  const [picking, setPicking] = useState<readonly number[]>([]);

  const attrs = (i: number) =>
    attrsFor(app.decisions[i], app.draftFor(app.photos[i]?.hash), !!app.photos[i]?.arwPath, settings.defaultArw);
  const rawPhotos = can.open.filter((i) => app.photos[i]?.arwPath);
  const given = new Set(can.open.map((i) => attrs(i).newName));
  const canCompare = targets.length > 1 && targets.length <= COMPARE_MAX;

  return {
    keep: () => app.decideMany(targets, "accept"),
    reject: () => app.decideMany(targets, "reject"),
    /** No decision; photos rejected before come back that way. */
    clear: () => app.decideMany(targets, null),
    restore: () => app.restorePhotos(targets, null),
    canClear: can.restorable.length > 0 || can.open.some((i) => app.decisions[i]),
    /** The photos the RAW switch is for, and whether all have it on. */
    rawPhotos,
    rawOn: rawPhotos.length > 0 && rawPhotos.every((i) => attrs(i).includeArw),
    rawSwitch: () => app.toggleArwMany(rawPhotos),
    /** The key: also the photos copied without their RAW. */
    raw: () => app.toggleArwMany(targets),
    addRaw: () => app.toggleAddRaw(targets),
    naming,
    name: () => (can.open.length > 0 ? setNaming(true) : false),
    /** The name all of them have, to begin with. */
    givenName: given.size === 1 ? [...given][0] : "",
    saveName: (name: string) => {
      app.renameMany(targets, name);
      setNaming(false);
    },
    stopNaming: () => setNaming(false),
    picking,
    category: () => (targets.length > 0 ? setPicking(targets) : false),
    /** For the photos under a heading, just marked. */
    categoryOf: (list: readonly number[]) => setPicking(list),
    stopPicking: () => setPicking([]),
    canCompare,
    compare: () => (canCompare ? app.compareIndices(targets) : false),
    edit: () => void openInEditor(targets.map((i) => app.photos[i]?.hash), t.review.editor),
    suggested: targets.filter((i) => app.groupSuggested[i]),
    acceptGroup: () => app.acceptGroup(targets),
    dismissGroup: () => app.dismissGroup(targets),
    open: () => (current === undefined ? false : app.showSingle(current)),
  } as const;
}

export type GridActions = ReturnType<typeof useGridActions>;
