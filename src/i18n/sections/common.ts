import { enPlural, plPlural, type Shape } from "../plural";

/** Words used on many screens. */
export const en = {
  cancel: "Cancel",
  settings: "Settings",
  photos: (n: number) => `${n} ${enPlural(n, "photo", "photos")}`,
  videos: (n: number) => `${n} ${enPlural(n, "video", "videos")}`,
};

export const pl: Shape<typeof en> = {
  cancel: "Anuluj",
  settings: "Ustawienia",
  photos: (n) => `${n} ${plPlural(n, "zdjęcie", "zdjęcia", "zdjęć")}`,
  videos: (n) => `${n} ${plPlural(n, "film", "filmy", "filmów")}`,
};
