import type { Shape } from "../plural";

/** What can be done to photos. One name for each, on the buttons, in the menus
 * and in the list of shortcuts of every view. */
export const en = {
  keep: "Keep",
  reject: "Reject",
  clear: "Clear decision",
  undo: "Undo",
  undoTitle: "Undo the last change (U)",
  restore: "Restore",
  raw: "RAW",
  addRaw: "Add RAW",
  name: "Rename",
  category: "Set category",
  compare: "Compare",
  grid: "Grid",
  focus: "Focus",
  focusTitle: "Mark sharp edges in green (P)",
  syncZoom: "Zoom together",
};

export const pl: Shape<typeof en> = {
  keep: "Zostaw",
  reject: "Odrzuć",
  clear: "Usuń decyzję",
  undo: "Cofnij",
  undoTitle: "Cofnij ostatnią zmianę (U)",
  restore: "Przywróć",
  raw: "RAW",
  addRaw: "Dodaj RAW",
  name: "Zmień nazwę",
  category: "Nadaj kategorię",
  compare: "Porównaj",
  grid: "Siatka",
  focus: "Ostrość",
  focusTitle: "Zaznacz ostre krawędzie na zielono (P)",
  syncZoom: "Wspólny zoom",
};
