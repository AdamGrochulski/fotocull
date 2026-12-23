import { type Shape } from "../plural";

/** Settings, save warning, quit, unsaved decisions. */
export const en = {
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
    defaultArw: "Copy the RAW with every kept photo (you can still turn it off per photo)",
    bursts: "Bursts",
    burstBefore: "Frames shot at most",
    burstAfter: "s apart are one burst",
    carryInBurst: "Carry the name and RAW choice to the next frame of a burst",
    cache: "Preview cache",
    onDisk: (size: string) => `${size} on disk`,
    clearHint: "Previews are made again when needed",
    clearUnavailable: "Available before a card is scanned",
    clearing: "Clearing...",
    clear: "Clear",
    faces: "Faces",
    detectFaces: "Count faces on the previews in the background",
    groupFrom: "Suggest Group from",
    groupAfter: "faces",
    facesHint:
      "A rough number of people, good for shots from the stage side. Nothing goes in Group until you say yes (Y).",
    about: "About",
    editor: "Photo editor",
    editorDefault: "The system's default program for each file",
    editorProgram: (path: string) => `Program: ${path}`,
    editorPick: "Choose program...",
    editorReset: "Use the default",
    editorHint:
      "O opens copied photos in it: the RAW when it was copied, otherwise the JPG. Affinity from the Microsoft Store has no program file to choose: keep the default and set Windows to open .ARW files in Affinity.",
  },
  save: {
    failed:
      "Your decisions can't be saved in the destination folder. They will be, once it's back.",
    tryAgain: "Try again",
  },
  quit: {
    message:
      "A copy is still running. Quit anyway? The photos not copied yet stay kept for next time.",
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

export const pl: Shape<typeof en> = {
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
      "Kopiuj RAW z każdym zostawionym zdjęciem (przy pojedynczym zdjęciu nadal możesz to wyłączyć)",
    bursts: "Serie",
    burstBefore: "Klatki zrobione w odstępie najwyżej",
    burstAfter: "s to jedna seria",
    carryInBurst: "Przenoś nazwę i wybór RAW na następną klatkę serii",
    cache: "Zapisane podglądy",
    onDisk: (size) => `${size} na dysku`,
    clearHint: "Podglądy zostaną utworzone ponownie, gdy będą potrzebne",
    clearUnavailable: "Dostępne przed skanowaniem karty",
    clearing: "Czyszczę...",
    clear: "Wyczyść",
    faces: "Twarze",
    detectFaces: "Licz twarze na podglądach w tle",
    groupFrom: "Podpowiadaj Grupowe od",
    groupAfter: "twarzy",
    facesHint:
      "Przybliżona liczba osób, dobra dla ujęć od strony sceny. Nic nie trafia do Grupowych bez twojego potwierdzenia (Y).",
    about: "O programie",
    editor: "Edytor zdjęć",
    editorDefault: "Domyślny program systemu dla każdego pliku",
    editorProgram: (path) => `Program: ${path}`,
    editorPick: "Wybierz program...",
    editorReset: "Użyj domyślnego",
    editorHint:
      "O otwiera w nim skopiowane zdjęcia: RAW, jeśli był kopiowany, a jeśli nie, to JPG. Affinity ze Sklepu Microsoft nie ma pliku programu do wskazania: zostaw domyślny i ustaw w Windows otwieranie plików .ARW w Affinity.",
  },
  save: {
    failed:
      "Nie można zapisać decyzji w folderze docelowym. Zapiszą się, gdy znów będzie dostępny.",
    tryAgain: "Spróbuj ponownie",
  },
  quit: {
    message:
      "Kopiowanie jeszcze trwa. Zamknąć mimo to? Nieskopiowane zdjęcia zostaną zachowane na następny raz.",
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
