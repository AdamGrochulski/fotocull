import { enPlural, plPlural, type Shape } from "../plural";

/** Step 1: the card, the scan, the folders. */
export const en = {
  step: "Card",
  /** Titles of the folder windows. */
  pickSource: "Choose the source card or folder",
  pickDest: "Choose the destination folder",

  name: (label: string) => `Card ${label}`,
  /** A card without a label, by its drive or folder. */
  noLabel: (where: string) => `SD card (${where})`,

  looking: "Looking for a card...",
  none: "Connect a card or choose a folder",
  noneText: "A card is found by itself.",
  next: "Connect the next card",
  several: "Which card?",
  first: "Choose where kept photos go",
  firstText: "Then connect a card. It is found by itself.",
  firstThenScan: "First choose where kept photos go. The scan starts after that.",
  ready: "Ready to scan.",
  cut: "The card was taken out before the scan ended. Put it back to scan it again.",
  cutBack: "The card was taken out before the scan ended.",
  scanError: (err: string) => `The scan failed: ${err}`,

  scan: "Scan",
  chooseFolder: "Choose folder",
  chooseDest: "Choose where to save",
  chooseOther: "Choose another folder",
  otherFolder: "Other folder",
  notACard: "Open a folder instead of a card",
  change: "Change",
  recent: "Recent folders",
  last: "Last folder",
  scanned: "Already scanned",
  waitForCopy: "Wait for the copy to finish",
  /** Asked when kept photos aren't copied yet. */
  changeDest: {
    message: (folder: string) =>
      `Kept photos are not copied yet. Your decisions stay with "${folder}" and come back when you choose it again.`,
    ok: "Change folder",
    cancel: "Go back",
  },

  keptGo: "Kept photos go to",
  safeCard: "Nothing changes on the card.",
  safeFolder: "Nothing changes in the source folder.",

  /** What is wrong with a folder, or how far its check got. */
  folder: {
    ok: "OK",
    notFound: "This folder doesn't exist.",
    notDir: "This is not a folder.",
    noRead: "No permission to read this folder.",
    noWrite: "No permission to write in this folder.",
    checking: "Checking...",
    untested: "Checked once you pick a card or folder.",
    overlap: "It overlaps the source card or folder, choose another.",
  },

  walking: (files: number, photos: number) =>
    `${files} ${enPlural(files, "file", "files")} checked, ${photos} ${enPlural(photos, "photo", "photos")} found`,
  stopping: "Stopping...",
  readingPhotos: "Photos",
  readingVideos: "Videos",

  /** "48 new photos and 2 videos from October 15." */
  found: (photos: number, videos: number, when: string | null) =>
    [
      photos > 0 ? `${photos} new ${enPlural(photos, "photo", "photos")}` : "",
      videos > 0 ? `${videos} ${photos > 0 ? "" : "new "}${enPlural(videos, "video", "videos")}` : "",
    ]
      .filter(Boolean)
      .join(" and ") + (when ? ` from ${when}.` : "."),
  leftOut: (photos: number, videos: number) => `${enItems(photos, videos)} ${enPlural(photos + videos, "is", "are")} left out, copied or rejected before.`,
  /** On hover, when the grid can do something about them. */
  leftOutHint: "The grid can bring back rejected photos and add a RAW that wasn't copied.",
  nothingNew: (photos: number, videos: number) =>
    `Nothing new: ${enItems(photos, videos)} here, all copied or rejected before.`,
  empty: "No photos or videos here.",
  start: "Start choosing",
  back: "Back to choosing",
  toDone: "Go to copying",
  showInGrid: "Show them in the grid",

  noRaw: "No RAW files.",
  someRaw: (n: number, all: number) => `${n} of ${all} photos have a RAW.`,
  rawOnly: (n: number) => `${n} ${enPlural(n, "photo has", "photos have")} only a RAW, so no preview.`,
  duplicates: (n: number) =>
    `${n} ${enPlural(n, "file is", "files are")} on the card more than once, shown and copied once.`,
  shared: (n: number) =>
    `Shared with ${n} other ${enPlural(n, "computer", "computers")}: what was copied or rejected there is left out too.`,
  sharedHint: "If two people copy the same photo before the folder syncs, it is copied twice. Nothing is lost.",
  unreadable: (n: number) => `${n} ${enPlural(n, "file or folder", "files or folders")} couldn't be read`,
  /** Reasons the scan gives by code. */
  reasons: {
    link: "a link, scan the folder it leads to",
    "odd name": "the name has characters the app can't read",
  },
  gone: "The card was taken out. Put it back before copying.",
  another: (name: string) => `Also connected: ${name}.`,
  scanIt: "Scan it",

  update: {
    failed: (err: string) => `Update failed: ${err}`,
    installing: (version: string) => `Installing fotocull ${version}`,
    available: (version: string, current: string) => `fotocull ${version} is available, you have ${current}.`,
    later: "Later",
    tryAgain: "Try again",
    install: "Update and restart",
  },
  release: "What's new in this version",
  author: "Adam Grochulski on GitHub",
};

function enItems(photos: number, videos: number): string {
  return [
    photos > 0 ? `${photos} ${enPlural(photos, "photo", "photos")}` : "",
    videos > 0 ? `${videos} ${enPlural(videos, "video", "videos")}` : "",
  ]
    .filter(Boolean)
    .join(" and ");
}

const zdjec = (n: number) => plPlural(n, "zdjęcie", "zdjęcia", "zdjęć");
const filmow = (n: number) => plPlural(n, "film", "filmy", "filmów");
const nowe = (n: number) => plPlural(n, "nowe", "nowe", "nowych");

function plItems(photos: number, videos: number): string {
  return [photos > 0 ? `${photos} ${zdjec(photos)}` : "", videos > 0 ? `${videos} ${filmow(videos)}` : ""]
    .filter(Boolean)
    .join(" i ");
}

export const pl: Shape<typeof en> = {
  step: "Karta",
  pickSource: "Wybierz kartę lub folder źródłowy",
  pickDest: "Wybierz folder docelowy",

  name: (label) => `Karta ${label}`,
  noLabel: (where) => `Karta SD (${where})`,

  looking: "Szukam karty...",
  none: "Podłącz kartę albo wybierz folder",
  noneText: "Karta wykryje się sama.",
  next: "Podłącz następną kartę",
  several: "Która karta?",
  first: "Wybierz, gdzie trafią zostawione zdjęcia",
  firstText: "Potem podłącz kartę. Wykryje się sama.",
  firstThenScan: "Najpierw wybierz, gdzie trafią zostawione zdjęcia. Potem ruszy skanowanie.",
  ready: "Gotowe do skanowania.",
  cut: "Karta została wyjęta przed końcem skanowania. Włóż ją, żeby zeskanować ją od nowa.",
  cutBack: "Karta została wyjęta przed końcem skanowania.",
  scanError: (err) => `Skanowanie nie powiodło się: ${err}`,

  scan: "Skanuj",
  chooseFolder: "Wybierz folder",
  chooseDest: "Wybierz, gdzie zapisać",
  chooseOther: "Wybierz inny folder",
  otherFolder: "Inny folder",
  notACard: "Otwórz folder zamiast karty",
  change: "Zmień",
  recent: "Ostatnie foldery",
  last: "Ostatni folder",
  scanned: "Już zeskanowana",
  waitForCopy: "Poczekaj, aż skończy się kopiowanie",
  changeDest: {
    message: (folder) =>
      `Zostawione zdjęcia nie są jeszcze skopiowane. Decyzje zostaną przy folderze "${folder}" i wrócą, gdy wybierzesz go ponownie.`,
    ok: "Zmień folder",
    cancel: "Wróć",
  },

  keptGo: "Zostawione zdjęcia trafią do",
  safeCard: "Na karcie nic się nie zmieni.",
  safeFolder: "W folderze źródłowym nic się nie zmieni.",

  folder: {
    ok: "OK",
    notFound: "Ten folder nie istnieje.",
    notDir: "To nie jest folder.",
    noRead: "Brak uprawnień do odczytu tego folderu.",
    noWrite: "Brak uprawnień do zapisu w tym folderze.",
    checking: "Sprawdzam...",
    untested: "Sprawdzę, gdy wybierzesz kartę lub folder.",
    overlap: "Nakłada się na kartę lub folder źródłowy, wybierz inny.",
  },

  walking: (files, photos) =>
    `Sprawdzone pliki: ${files}, znalezione zdjęcia: ${photos}`,
  stopping: "Zatrzymuję...",
  readingPhotos: "Zdjęcia",
  readingVideos: "Filmy",

  found: (photos, videos, when) =>
    [
      photos > 0 ? `${photos} ${nowe(photos)} ${zdjec(photos)}` : "",
      videos > 0
        ? `${videos} ${photos > 0 ? "" : `${plPlural(videos, "nowy", "nowe", "nowych")} `}${filmow(videos)}`
        : "",
    ]
      .filter(Boolean)
      .join(" i ") + (when ? ` z ${when}.` : "."),
  leftOut: (photos, videos) => `Pominięte, bo wcześniej skopiowane lub odrzucone: ${plItems(photos, videos)}.`,
  leftOutHint: "W siatce można przywrócić odrzucone zdjęcia i dodać RAW, który nie był kopiowany.",
  nothingNew: (photos, videos) => `Nic nowego. Wszystko już skopiowane lub odrzucone: ${plItems(photos, videos)}.`,
  empty: "Nie ma tu zdjęć ani filmów.",
  start: "Zacznij wybierać",
  back: "Wróć do wybierania",
  toDone: "Przejdź do kopiowania",
  showInGrid: "Pokaż je w siatce",

  noRaw: "Brak plików RAW.",
  someRaw: (n, all) => `${n} z ${all} zdjęć ${plPlural(n, "ma", "mają", "ma")} RAW.`,
  rawOnly: (n) => `${n} ${zdjec(n)} ${plPlural(n, "ma", "mają", "ma")} tylko RAW, więc bez podglądu.`,
  duplicates: (n) =>
    `${n} ${plPlural(n, "plik jest", "pliki są", "plików jest")} na karcie więcej niż raz, a ` +
    `${plPlural(n, "pokaże i skopiuje", "pokażą i skopiują", "pokaże i skopiuje")} się raz.`,
  shared: (n) =>
    `Folder wspólny z ${n} ${plPlural(n, "innym komputerem", "innymi komputerami", "innymi komputerami")}: ` +
    "to, co tam skopiowano lub odrzucono, też jest pominięte.",
  sharedHint:
    "Jeśli dwie osoby skopiują to samo zdjęcie, zanim folder się zsynchronizuje, będzie w nim dwa razy. Nic nie przepadnie.",
  unreadable: (n) =>
    `Nie udało się odczytać: ${n} ${plPlural(n, "plik lub folder", "pliki lub foldery", "plików lub folderów")}`,
  reasons: {
    link: "to link, przeskanuj folder, do którego prowadzi",
    "odd name": "nazwa ma znaki, których aplikacja nie odczyta",
  },
  gone: "Karta została wyjęta. Włóż ją przed kopiowaniem.",
  another: (name) => `Podłączona jest też ${name}.`,
  scanIt: "Skanuj ją",

  update: {
    failed: (err) => `Aktualizacja nie powiodła się: ${err}`,
    installing: (version) => `Instaluję fotocull ${version}`,
    available: (version, current) => `Jest już fotocull ${version}, masz ${current}.`,
    later: "Później",
    tryAgain: "Spróbuj ponownie",
    install: "Zaktualizuj i uruchom ponownie",
  },
  release: "Co nowego w tej wersji",
  author: "Adam Grochulski na GitHubie",
};
