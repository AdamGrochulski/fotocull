import { enPlural, plPlural, type Shape } from "../plural";

/** Summary, settings, save warning, quit, unsaved decisions. */
export const en = {
  summary: {
    title: "Session complete",
    copied: (photos: number, videos: number, files: number) =>
      "Copied " +
      [
        photos > 0 || videos === 0 ? `${photos} ${enPlural(photos, "photo", "photos")}` : "",
        videos > 0 ? `${videos} ${enPlural(videos, "video", "videos")}` : "",
      ]
        .filter(Boolean)
        .join(" and ") +
      ` (${files} ${enPlural(files, "file", "files")}).`,
    accepted: "Accepted",
    rejected: "Rejected",
    withArw: "With ARW",
    renamed: "Renamed",
    videosKept: "Videos kept",
    savedTo: "Saved to",
    openFolder: "Open folder",
    stopped:
      "Copying was stopped. The accepted photos that weren't copied are kept: scan again to finish them.",
    errors: (n: number) => `${n} ${enPlural(n, "error", "errors")} during copy:`,
    scanAgain: "Scan again",
    newSession: "New session",
    scanAgainNote:
      "“Scan again” re-scans the same source: photos already copied are now hidden via the manifest.",
  },
  settings: {
    language: "Language",
    languageAuto: "Same as the system",
    // Each language is named in its own language, in both dictionaries.
    languageEn: "English",
    languagePl: "Polski",
    keys: "Keys when choosing",
    keysUpDown: "Up and down decide",
    keysClassic: "Left and right decide",
    keep: "keep",
    reject: "reject",
    move: "next, previous",
    copying: "Copying",
    defaultArw: "Copy the ARW with every kept photo (you can still turn it off per photo)",
    bursts: "Bursts",
    burstBefore: "Frames shot at most",
    burstAfter: "s apart are one burst",
    carryInBurst: "Carry the name and ARW choice to the next frame of a burst",
    cache: "Preview cache",
    onDisk: (size: string) => `${size} on disk`,
    clearHint: "Previews are made again when needed",
    clearUnavailable: "Available before a card is scanned",
    clearing: "Clearing…",
    clear: "Clear",
    faces: "Faces",
    detectFaces: "Count faces on the previews in the background",
    groupFrom: "Suggest Group from",
    groupAfter: "faces",
    facesHint:
      "The count is a rough number of people, good for shots from the stage side. From the back of the room only heads show and few faces are found. Nothing goes in Group until you say yes (Y).",
    about: "About",
    editor: "Photo editor",
    editorDefault: "The system's default program for each file",
    editorProgram: (path: string) => `Program: ${path}`,
    editorPick: "Choose program…",
    editorReset: "Use the default",
    editorHint:
      "O opens copied photos in it: the ARW when it was copied, otherwise the JPG. Affinity from the Microsoft Store has no program file to choose: keep the default and set Windows to open ARW files in Affinity.",
  },
  save: {
    failed:
      "Can't save review progress in the destination folder. Your decisions are kept and saved once it's reachable.",
    tryAgain: "Try again",
  },
  quit: {
    message:
      "A copy is still running. Quit anyway? It stops now, and photos not copied yet stay accepted for next time.",
    quit: "Quit",
    keepCopying: "Keep copying",
  },
  unsaved: {
    quit: "Your latest decisions aren't saved in the destination folder. Quit and lose them?",
    quitAnyway: "Quit anyway",
    keepOpen: "Keep open",
    scan: "Your latest decisions aren't saved in the last destination folder. Start a new scan and lose them?",
    scanAnyway: "Scan anyway",
    update: "Your latest decisions aren't saved in the destination folder. Update and lose them?",
    updateAnyway: "Update anyway",
    goBack: "Go back",
  },
};

const zdjec = (n: number) => plPlural(n, "zdjęcie", "zdjęcia", "zdjęć");

export const pl: Shape<typeof en> = {
  summary: {
    title: "Sesja zakończona",
    copied: (photos, videos, files) =>
      "Skopiowano " +
      [
        photos > 0 || videos === 0 ? `${photos} ${zdjec(photos)}` : "",
        videos > 0 ? `${videos} ${plPlural(videos, "film", "filmy", "filmów")}` : "",
      ]
        .filter(Boolean)
        .join(" i ") +
      ` (${files} ${plPlural(files, "plik", "pliki", "plików")}).`,
    accepted: "Zaakceptowane",
    rejected: "Odrzucone",
    withArw: "Z ARW",
    renamed: "Z nową nazwą",
    videosKept: "Zaakceptowane filmy",
    savedTo: "Zapisano w",
    openFolder: "Otwórz folder",
    stopped:
      "Kopiowanie zostało przerwane. Zaakceptowane zdjęcia, których nie skopiowano, są zapamiętane: " +
      "zeskanuj ponownie, żeby dokończyć ich kopiowanie.",
    errors: (n) => `${n} ${plPlural(n, "błąd", "błędy", "błędów")} podczas kopiowania:`,
    scanAgain: "Skanuj ponownie",
    newSession: "Nowa sesja",
    scanAgainNote:
      "„Skanuj ponownie” przeskanuje to samo źródło. Zdjęcia już skopiowane będą ukryte, bo zapisuje je manifest.",
  },
  settings: {
    language: "Język",
    languageAuto: "Jak w systemie",
    languageEn: "English",
    languagePl: "Polski",
    keys: "Klawisze przy wybieraniu",
    keysUpDown: "Decydują góra i dół",
    keysClassic: "Decydują lewo i prawo",
    keep: "zostaw",
    reject: "odrzuć",
    move: "następne, poprzednie",
    copying: "Kopiowanie",
    defaultArw:
      "Kopiuj ARW z każdym zaakceptowanym zdjęciem (przy pojedynczym zdjęciu nadal możesz to wyłączyć)",
    bursts: "Serie",
    burstBefore: "Klatki zrobione w odstępie najwyżej",
    burstAfter: "s to jedna seria",
    carryInBurst: "Przenoś nazwę i wybór ARW na następną klatkę serii",
    cache: "Podglądy w pamięci podręcznej",
    onDisk: (size) => `${size} na dysku`,
    clearHint: "Podglądy zostaną utworzone ponownie, gdy będą potrzebne",
    clearUnavailable: "Dostępne przed skanowaniem karty",
    clearing: "Czyszczę…",
    clear: "Wyczyść",
    faces: "Twarze",
    detectFaces: "Licz twarze na podglądach w tle",
    groupFrom: "Podpowiadaj Grupowe od",
    groupAfter: "twarzy",
    facesHint:
      "Liczba twarzy to przybliżona liczba osób, dobra dla ujęć od strony sceny. Z tyłu sali widać same głowy i twarzy znajdzie się mało. Nic nie trafia do Grupowych bez Twojego potwierdzenia (Y).",
    about: "O programie",
    editor: "Edytor zdjęć",
    editorDefault: "Domyślny program systemu dla każdego pliku",
    editorProgram: (path) => `Program: ${path}`,
    editorPick: "Wybierz program…",
    editorReset: "Użyj domyślnego",
    editorHint:
      "O otwiera w nim skopiowane zdjęcia: ARW, jeśli było kopiowane, inaczej JPG. Affinity ze Sklepu Microsoft nie ma pliku programu do wskazania: zostaw domyślny i ustaw w Windows otwieranie plików ARW w Affinity.",
  },
  save: {
    failed:
      "Nie udało się zapisać postępu przeglądu w folderze docelowym. Twoje decyzje są zachowane " +
      "i zapiszą się, gdy folder znów będzie dostępny.",
    tryAgain: "Spróbuj ponownie",
  },
  quit: {
    message:
      "Kopiowanie jeszcze trwa. Zamknąć mimo to? Zatrzyma się teraz, a zdjęcia jeszcze nieskopiowane " +
      "pozostaną zaakceptowane na następny raz.",
    quit: "Zamknij",
    keepCopying: "Kopiuj dalej",
  },
  unsaved: {
    quit: "Ostatnie decyzje nie są zapisane w folderze docelowym. Zamknąć i je stracić?",
    quitAnyway: "Zamknij mimo to",
    keepOpen: "Nie zamykaj",
    scan: "Ostatnie decyzje nie są zapisane w poprzednim folderze docelowym. Zacząć nowe skanowanie i je stracić?",
    scanAnyway: "Skanuj mimo to",
    update: "Ostatnie decyzje nie są zapisane w folderze docelowym. Zaktualizować i je stracić?",
    updateAnyway: "Aktualizuj mimo to",
    goBack: "Wróć",
  },
};
