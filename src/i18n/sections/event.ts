import { enPlural, plPlural, type Shape } from "../plural";

/** Categories, labels, the agenda, camera clocks and the event window. */
export const en = {
  /** Names of the categories every event has (saved with the first label). */
  builtin: {
    partners: "Partners",
    group: "Group",
    breaks: "Breaks",
  },
  kinds: {
    lecture: "lecture",
    partners: "partners",
    group: "group",
    breaks: "breaks",
    custom: "own",
  },
  button: "Event",
  buttonTitle: "Categories, agenda and camera clocks (E)",
  keys: {
    categories: "categories",
    pick: "all categories",
    resetAuto: "lecture by time",
    event: "event",
  },
  chips: {
    label: "Categories",
    add: "+ category",
    addTitle: "Add or take off a category (K, Shift+1-9)",
    autoTitle: (name: string) => `${name}: by the time the photo was taken. Click to take it off`,
    manualTitle: (name: string) => `${name}: set by hand. Click to take it off`,
    keyTitle: (key: number) => `Shift+${key}`,
    resetAuto: "by time",
    resetAutoTitle: "Lecture and break by time again (Shift+0)",
  },
  picker: {
    title: (n: number) => `Categories of ${n} ${enPlural(n, "photo", "photos")}`,
    placeholder: "Find a category",
    empty: "No category matches.",
    some: "some",
  },
  filter: {
    label: "Category",
    any: "Any category",
    none: "No category",
  },
  badges: {
    auto: "by time",
  },
  dialog: {
    title: "Event",
    close: "Close",
    categories: "Categories",
    categoriesHint:
      "Shift+1-9 put the first nine on the photo or the selection, or take them off. In the grid 1-9 do it too. K lists them all.",
    counts: (auto: number, manual: number) => `${auto} by time, ${manual} by hand`,
    moveUp: "Move up",
    moveDown: "Move down",
    remove: "Delete",
    removeTitle: "Delete the category (photos keep their other labels)",
    removeConfirm: (name: string, n: number) =>
      `Delete "${name}"? ${n} ${enPlural(n, "photo has", "photos have")} it set by hand.`,
    builtinTitle: "Every event has this category",
    addPlaceholder: "New category, e.g. Stage",
    add: "Add",
    nameTitle: "Name, also of its folder",
  },
};

export const pl: Shape<typeof en> = {
  builtin: {
    partners: "Partnerzy",
    group: "Grupowe",
    breaks: "Przerwy",
  },
  kinds: {
    lecture: "wykład",
    partners: "partnerzy",
    group: "grupowe",
    breaks: "przerwy",
    custom: "własna",
  },
  button: "Wydarzenie",
  buttonTitle: "Kategorie, agenda i zegary aparatów (E)",
  keys: {
    categories: "kategorie",
    pick: "wszystkie kategorie",
    resetAuto: "wykład wg czasu",
    event: "wydarzenie",
  },
  chips: {
    label: "Kategorie",
    add: "+ kategoria",
    addTitle: "Dodaj lub zdejmij kategorię (K, Shift+1-9)",
    autoTitle: (name) => `${name}: wg godziny zrobienia zdjęcia. Kliknij, żeby zdjąć`,
    manualTitle: (name) => `${name}: ustawione ręcznie. Kliknij, żeby zdjąć`,
    keyTitle: (key) => `Shift+${key}`,
    resetAuto: "wg czasu",
    resetAutoTitle: "Wykład i przerwa znowu wg czasu (Shift+0)",
  },
  picker: {
    title: (n) => `Kategorie: ${n} ${plPlural(n, "zdjęcie", "zdjęcia", "zdjęć")}`,
    placeholder: "Szukaj kategorii",
    empty: "Żadna kategoria nie pasuje.",
    some: "część",
  },
  filter: {
    label: "Kategoria",
    any: "Każda kategoria",
    none: "Bez kategorii",
  },
  badges: {
    auto: "wg czasu",
  },
  dialog: {
    title: "Wydarzenie",
    close: "Zamknij",
    categories: "Kategorie",
    categoriesHint:
      "Shift+1-9 dodają pierwsze dziewięć do zdjęcia albo zaznaczenia lub je zdejmują. W siatce działają też same 1-9. K pokazuje wszystkie.",
    counts: (auto, manual) => `${auto} wg czasu, ${manual} ręcznie`,
    moveUp: "Wyżej",
    moveDown: "Niżej",
    remove: "Usuń",
    removeTitle: "Usuń kategorię (zdjęcia zachowują inne etykiety)",
    removeConfirm: (name, n) =>
      `Usunąć „${name}”? ${n} ${plPlural(n, "zdjęcie ma", "zdjęcia mają", "zdjęć ma")} ją ustawioną ręcznie.`,
    builtinTitle: "Ta kategoria jest w każdym wydarzeniu",
    addPlaceholder: "Nowa kategoria, np. Scena",
    add: "Dodaj",
    nameTitle: "Nazwa, także folderu",
  },
};
