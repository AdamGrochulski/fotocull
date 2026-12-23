import { enPlural, plPlural, type Shape } from "../plural";

/** Grid and job progress. */
export const en = {
  /** The row on top: what is shown and how. */
  show: {
    label: "Show",
    names: {
      all: "All",
      undecided: "Undecided",
      kept: "Kept",
      rejected: "Rejected",
    },
    /** Photos from earlier sessions, and those copied in this one. */
    earlier: "Earlier",
    earlierTitle: "Photos already copied, or rejected in an earlier session",
    earlierNames: {
      copied: "Copied",
      rejectedEarlier: "Rejected earlier",
      noRaw: "Copied without RAW",
    },
    bursts: "Bursts",
    burstsTitle: (gapSec: number) => `Group frames shot within ${gapSec} s in one tile (S opens one burst)`,
    blocksTitle: "Split by talk, or where no photo was taken for this long",
    byLecture: "By talk",
    block: (min: number) => (min === 0 ? "No blocks" : `Blocks: ${min < 60 ? `${min} min` : `${min / 60} h`}`),
  },
  section: {
    noTime: "No time recorded",
    selectTitle: "Select all photos under this heading",
    categoryTitle: "Set a category for all photos under this heading",
  },
  empty: {
    filter: "No photos match this filter.",
    clear: "Show all photos",
    /** Everything on the card was copied or rejected before. */
    handled: "Nothing left to choose here.",
    /** The card has no photos. */
    none: "No photos.",
  },
  photos: "Photos",
  gridTitle: "Back to one photo (G)",
  /** Names of the grid's own keys; the rest are in `actions`. */
  keys: {
    burst: "Open or close burst",
    open: "Open photo",
    selectAll: "Select all",
    clickSelect: "Select more with a click",
    selectMove: "Select with the arrows",
    move: "Move between photos",
    unselect: "Clear selection, then back to one photo",
    copyNow: (n: number) => (n > 0 ? `Copy ${n} now` : "Copy now"),
    stopFaces: (done: number, total: number) => `Stop counting faces (${done} of ${total})`,
  },
  /** Said of a photo: under its name and on hover. */
  photo: {
    burst: (n: number) => `${n} ${enPlural(n, "frame", "frames")}`,
    burstOpen: (n: number) => `Burst of ${n}: show every frame (S)`,
    burstClose: "Fold the burst (S)",
    nth: (k: number, n: number) => `frame ${k} of ${n}`,
    rawOnly: "RAW only",
    noPreview: "No preview",
    slow: "slow shutter",
    raw: "with RAW",
    kept: "kept",
    keptOf: (k: number, n: number) => `${k} of ${n} kept`,
    rejected: "rejected",
    selected: "selected",
    copying: "copying",
    copied: "copied",
    rejectedEarlier: "rejected earlier",
    noRaw: "copied without RAW",
    rawQueued: "RAW will be added",
  },
  bar: {
    selected: (n: number) => `${n} selected`,
    unselect: "Clear selection",
    rename: "Rename (N)",
    rawTitle: "Copy the RAW files too (R)",
    compareMax: (n: number) => `Compare works with up to ${n} photos`,
    groupYes: (n: number) => `Group: yes (${n})`,
    groupNo: "Group: no",
  },
  naming: {
    label: (n: number) => (n === 1 ? "New name" : `Name for ${n} photos`),
    placeholder: "Empty: original name",
    original: "Original names stay",
    apply: "Save",
  },
  job: {
    stopping: "Stopping...",
    /** Time left, rounded the way people say it. */
    eta: {
      fewSeconds: "a few seconds left",
      seconds: (s: number) => `about ${s} s left`,
      minutes: (min: number) => `about ${min} min left`,
      hours: (h: number, min: number) => `about ${h} h ${min} min left`,
    },
  },
};

/** "1.5" reads "1,5" in Polish. */
const plNum = (n: number) => String(n).replace(".", ",");

export const pl: Shape<typeof en> = {
  show: {
    label: "Pokaż",
    names: {
      all: "Wszystkie",
      undecided: "Bez decyzji",
      kept: "Zostawione",
      rejected: "Odrzucone",
    },
    earlier: "Wcześniejsze",
    earlierTitle: "Zdjęcia już skopiowane albo odrzucone we wcześniejszej sesji",
    earlierNames: {
      copied: "Skopiowane",
      rejectedEarlier: "Odrzucone wcześniej",
      noRaw: "Skopiowane bez RAW",
    },
    bursts: "Serie",
    burstsTitle: (gapSec) => `Grupuj klatki zrobione w odstępie do ${plNum(gapSec)} s na jednym kafelku (S otwiera serię)`,
    blocksTitle: "Podziel według prelekcji albo tam, gdzie przez tyle czasu nie było zdjęć",
    byLecture: "Prelekcje",
    block: (min) => (min === 0 ? "Bez bloków" : `Bloki: ${min < 60 ? `${min} min` : `${min / 60} h`}`),
  },
  section: {
    noTime: "Bez godziny",
    selectTitle: "Zaznacz wszystkie zdjęcia pod tym nagłówkiem",
    categoryTitle: "Nadaj kategorię wszystkim zdjęciom pod tym nagłówkiem",
  },
  empty: {
    filter: "Żadne zdjęcie nie pasuje do tego filtra.",
    clear: "Pokaż wszystkie zdjęcia",
    handled: "Nie ma tu już nic do wyboru.",
    none: "Brak zdjęć.",
  },
  photos: "Zdjęcia",
  gridTitle: "Wróć do jednego zdjęcia (G)",
  keys: {
    burst: "Otwórz lub zwiń serię",
    open: "Otwórz zdjęcie",
    selectAll: "Zaznacz wszystkie",
    clickSelect: "Zaznacz więcej kliknięciem",
    selectMove: "Zaznacz strzałkami",
    move: "Przechodź między zdjęciami",
    unselect: "Usuń zaznaczenie, potem wróć do jednego zdjęcia",
    copyNow: (n) => (n > 0 ? `Skopiuj teraz (${n})` : "Skopiuj teraz"),
    stopFaces: (done, total) => `Przestań liczyć twarze (${done} z ${total})`,
  },
  photo: {
    burst: (n) => `${n} ${plPlural(n, "klatka", "klatki", "klatek")}`,
    burstOpen: (n) => `Seria, ${n} ${plPlural(n, "klatka", "klatki", "klatek")}: pokaż wszystkie (S)`,
    burstClose: "Zwiń serię (S)",
    nth: (k, n) => `klatka ${k} z ${n}`,
    rawOnly: "tylko RAW",
    noPreview: "Brak podglądu",
    slow: "długi czas",
    raw: "z RAW",
    kept: "zostawione",
    keptOf: (k, n) => `zostawione ${k} z ${n}`,
    rejected: "odrzucone",
    selected: "zaznaczone",
    copying: "kopiowane",
    copied: "skopiowane",
    rejectedEarlier: "odrzucone wcześniej",
    noRaw: "skopiowane bez RAW",
    rawQueued: "RAW zostanie dodany",
  },
  bar: {
    selected: (n) => `${n} ${plPlural(n, "zaznaczone", "zaznaczone", "zaznaczonych")}`,
    unselect: "Usuń zaznaczenie",
    rename: "Zmień nazwę (N)",
    rawTitle: "Kopiuj też pliki RAW (R)",
    compareMax: (n) => `Porównać można najwyżej ${n} zdjęcia`,
    groupYes: (n) => `Grupowe: tak (${n})`,
    groupNo: "Grupowe: nie",
  },
  naming: {
    label: (n) => (n === 1 ? "Nowa nazwa" : `Nazwa dla ${n} zdjęć`),
    placeholder: "Puste: oryginalna nazwa",
    original: "Zostaną oryginalne nazwy",
    apply: "Zapisz",
  },
  job: {
    stopping: "Zatrzymuję...",
    eta: {
      fewSeconds: "zostało kilka sekund",
      seconds: (s) => `zostało ok. ${s} s`,
      minutes: (min) => `zostało ok. ${min} min`,
      hours: (h, min) => `zostało ok. ${h} h ${min} min`,
    },
  },
};
