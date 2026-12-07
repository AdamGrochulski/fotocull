import { enPlural, plPlural, type Shape } from "../plural";

/** Words used on many screens. */
export const en = {
  accept: "Accept",
  reject: "Reject",
  undo: "Undo",
  cancel: "Cancel",
  done: "Done",
  settings: "Settings",
  photos: (n: number) => `${n} ${enPlural(n, "photo", "photos")}`,
  clips: (n: number) => `${n} ${enPlural(n, "video", "videos")}`,
  items: (n: number) => `${n} ${enPlural(n, "item", "items")}`,
  keys: {
    title: "Keyboard shortcuts",
    more: "? more",
    less: "less",
    moreTitle: "All shortcuts (?)",
  },
};

export const pl: Shape<typeof en> = {
  accept: "Zaakceptuj",
  reject: "Odrzuć",
  undo: "Cofnij",
  cancel: "Anuluj",
  done: "Gotowe",
  settings: "Ustawienia",
  photos: (n) => `${n} ${plPlural(n, "zdjęcie", "zdjęcia", "zdjęć")}`,
  clips: (n) => `${n} ${plPlural(n, "film", "filmy", "filmów")}`,
  items: (n) => `${n} ${plPlural(n, "plik", "pliki", "plików")}`,
  keys: {
    title: "Skróty klawiszowe",
    more: "? więcej",
    less: "mniej",
    moreTitle: "Wszystkie skróty (?)",
  },
};
