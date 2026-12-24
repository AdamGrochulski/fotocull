import { enPlural, plPlural, type Shape } from "../plural";

/** Polish decimal comma ("1,7"). */
const plNum = (x: number, digits: number) => x.toFixed(digits).replace(".", ",");

/** Start, scan, shoot report, summary, settings, update, save warning, quit, unsaved decisions. */
export const en = {
  start: {
    tagline: "Fast photo culling from your SD card: keep, reject, copy.",
    release: "What's new in this version",
    author: "Adam Grochulski on GitHub",
    pickSource: "Choose the source card or folder",
    pickDest: "Choose the destination folder",
    scanError: (err: string) => `Scan error: ${err}`,
    scan: "Scan media",
    needFolders: "First choose a valid source and destination folder",
    source: "Source folder (SD card)",
    dest: "Destination folder",
    choose: "Choose…",
    change: "Change…",
    notSelected: "Not selected.",
    recent: "Recent",
    ok: "OK",
    notFound: "Path does not exist.",
    notDir: "Not a folder.",
    noRead: "No read permission.",
    noWrite: "No write permission.",
    checking: "Checking…",
    untested: "Checked once you choose the source.",
    overlap: "Overlaps the source card or folder, choose another.",
  },
  scan: {
    checking: "Checking files…",
    scanning: "Scanning media…",
    photos: "Photos",
    videos: "Videos",
    filesScanned: (n: number) => `Files scanned: ${n}`,
    photosFound: (n: number) => `Photos found: ${n}`,
    stopping: "Stopping…",
    result: "Scan result",
    waitForCopy: "Wait for the copy to finish",
    changeFolders: "Change folders",
    startReview: "Start review",
    skipped: (photos: number, videos: number) =>
      `Skipped ${photos} ${enPlural(photos, "photo", "photos")}` +
      (videos > 0 ? ` and ${videos} ${enPlural(videos, "video", "videos")}` : "") +
      " already handled earlier (copied or rejected), matched by content hash.",
    earlierHint: (noRaw: number) =>
      `In the grid, "rejected earlier" can bring back a reject and "no RAW" can add the ARW of ${
        noRaw === 1 ? "a photo" : "photos"
      } copied without it.`,
    duplicates: (n: number) =>
      n === 1
        ? "1 file is on the card more than once (same content in another folder), so it is shown and copied once."
        : `${n} files are on the card more than once (same content in another folder), so each is shown and copied once.`,
    shared: (n: number) =>
      `This destination is shared with ${n} other ${enPlural(n, "computer", "computers")}: what was ` +
      "copied or rejected there is skipped here too. If two people copy the same photo before " +
      "the folder syncs, it is copied twice; nothing is lost.",
    unreadable: (n: number) =>
      n === 1
        ? "1 file or folder could not be read and was left out"
        : `${n} files or folders could not be read and were left out`,
    /** Reasons the scan gives by code. */
    leftOut: {
      link: "a link, scan the folder it leads to",
      "odd name": "the name has characters the app can't read",
    },
    total: "Photos total",
    pairs: "JPG+ARW pairs",
    jpgOnly: "JPG only",
    arwOnly: "ARW only",
    videosMp4: "Videos (MP4)",
    nothingNew: "Nothing new: every item here was already copied or rejected in an earlier session.",
    noFiles: "No JPG/ARW/MP4 files found in the selected folder.",
    name: "Name",
    folder: "Folder",
    video: "Video",
  },
  report: {
    title: "Shoot report",
    fromExif: (n: number) => `from the EXIF of ${n} ${enPlural(n, "photo", "photos")}`,
    slower: "slower than 1/60 s",
    slowest: (shutter: string) => `slowest ${shutter}`,
    notAvailable: "n/a",
    highestIso: "highest ISO",
    atIsoMax: (n: number) => `${n} ${enPlural(n, "photo", "photos")} at it`,
    bursts: (n: number) => enPlural(n, "burst", "bursts"),
    framesInBursts: (n: number) => `${n} ${enPlural(n, "frame", "frames")} in them`,
    overexposed: (_n: number) => "overexposed",
    checked: (done: number, total: number) => `${done}/${total} checked`,
    allChecked: "all checked",
    unknownLens: "Unknown lens",
    mostly: (f: string) => `mostly f/${f}`,
    opensTo: (f: number) => `opens to f/${f}`,
    allGood: "Exposure looks under control for this shoot.",
    tips: {
      isoLimit: {
        title: (isoMax: number) => `Raise the Auto ISO limit above ${isoMax}`,
        detail: (count: number, pct: number, isoMax: number, slow: number) =>
          `${count} ${enPlural(count, "photo", "photos")} (${pct}%) sit exactly at ISO ${isoMax}, ` +
          `and ${slow} of them are slower than 1/60 s: the camera ran out of ISO and lengthened ` +
          "the shutter instead. A limit of 3200-6400 keeps faces sharp; the extra noise is fine online.",
      },
      motionBlur: {
        title: () => "Watch for motion blur",
        detail: (count: number, pct: number, slowest: string) =>
          `${count} ${enPlural(count, "photo", "photos")} (${pct}%) were shot slower than 1/30 s, ` +
          `down to ${slowest}. Stabilisation steadies the camera, not the people. For moving ` +
          "subjects use 1/125 s (shutter priority, S) and let ISO rise.",
      },
      openLens: {
        title: (lens: string) => `Open up the ${lens}`,
        detail: (maxAperture: number, medianF: number, stops: number, slow: number, count: number) =>
          `It can do f/${maxAperture} but was used around f/${medianF.toFixed(1)} ` +
          `(${stops.toFixed(1)} stops less light) while ${slow} of its ${count} ` +
          `${enPlural(count, "photo", "photos")} were slower than 1/60 s. ` +
          `Indoors, f/${maxAperture}-2.8 buys a faster shutter.`,
      },
      clipping: {
        title: () => "Highlights are clipping",
        detail: (overexposed: number, analysed: number) =>
          `${overexposed} of ${analysed} ${enPlural(analysed, "photo", "photos")} have over 5% ` +
          "blown-out pixels. Try -0.7 EV exposure compensation against bright screens and " +
          "windows, or turn on zebras.",
      },
    },
  },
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
    arrows: "Arrow keys in single view",
    decide: "Decide",
    keep: "keep",
    reject: "reject",
    move: "Move",
    next: "next",
    previous: "previous",
    decideWith: "decide with",
    copying: "Copying",
    defaultArw: "Copy the ARW with every kept photo (you can still turn it off per photo)",
    bursts: "Bursts",
    burstBefore: "Frames shot at most",
    burstAfter: "s apart are one burst",
    carryInBurst: "Carry the name and ARW choice to the next frame of a burst",
    cache: "Preview cache",
    onDisk: (size: string) => `${size} on disk`,
    clearHint: "Previews are made again when needed",
    clearUnavailable: "Available on the start and summary screens",
    clearing: "Clearing…",
    clear: "Clear",
    faces: "Faces",
    detectFaces: "Count faces on the previews in the background",
    groupFrom: "Suggest Group from",
    groupAfter: "faces",
    facesHint:
      "The count is a rough number of people, good for shots from the stage side. From the back of the room only heads show and few faces are found. Nothing goes in Group until you say yes (Y).",
    editor: "Photo editor",
    editorDefault: "The system's default program for each file",
    editorProgram: (path: string) => `Program: ${path}`,
    editorPick: "Choose program…",
    editorReset: "Use the default",
    editorHint:
      "O opens copied photos in it: the ARW when it was copied, otherwise the JPG. Affinity from the Microsoft Store has no program file to choose: keep the default and set Windows to open ARW files in Affinity.",
  },
  update: {
    failed: (err: string) => `Update failed: ${err}`,
    installing: (version: string) => `Installing fotocull ${version}`,
    available: (current: string) => `is available (you have ${current}).`,
    later: "Later",
    tryAgain: "Try again",
    install: "Update and restart",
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
/** "z 40 zdjęć" (genitive). */
const zZdjec = (n: number) => plPlural(n, "zdjęcia", "zdjęć", "zdjęć");

export const pl: Shape<typeof en> = {
  start: {
    tagline: "Szybka selekcja zdjęć z karty SD: zostaw, odrzuć, skopiuj.",
    release: "Co nowego w tej wersji",
    author: "Adam Grochulski na GitHubie",
    pickSource: "Wybierz kartę lub folder źródłowy",
    pickDest: "Wybierz folder docelowy",
    scanError: (err) => `Błąd skanowania: ${err}`,
    scan: "Skanuj",
    needFolders: "Najpierw wybierz poprawny folder źródłowy i docelowy",
    source: "Folder źródłowy (karta SD)",
    dest: "Folder docelowy",
    choose: "Wybierz…",
    change: "Zmień…",
    notSelected: "Nie wybrano.",
    recent: "Ostatnie",
    ok: "OK",
    notFound: "Ta ścieżka nie istnieje.",
    notDir: "To nie jest folder.",
    noRead: "Brak uprawnień do odczytu.",
    noWrite: "Brak uprawnień do zapisu.",
    checking: "Sprawdzam…",
    untested: "Sprawdzę, gdy wybierzesz źródło.",
    overlap: "Nakłada się na kartę lub folder źródłowy, wybierz inny.",
  },
  scan: {
    checking: "Sprawdzam pliki…",
    scanning: "Skanuję nośnik…",
    photos: "Zdjęcia",
    videos: "Filmy",
    filesScanned: (n) => `Przeskanowane pliki: ${n}`,
    photosFound: (n) => `Znalezione zdjęcia: ${n}`,
    stopping: "Zatrzymuję…",
    result: "Wynik skanowania",
    waitForCopy: "Poczekaj, aż skończy się kopiowanie",
    changeFolders: "Zmień foldery",
    startReview: "Zacznij przegląd",
    skipped: (photos, videos) =>
      `Pominięto ${photos} ${zdjec(photos)}` +
      (videos > 0 ? ` i ${videos} ${plPlural(videos, "film", "filmy", "filmów")}` : "") +
      ", które już wcześniej skopiowano lub odrzucono (rozpoznane po zawartości pliku).",
    earlierHint: (noRaw) =>
      "W siatce filtr „odrzucone wcześniej” pozwala cofnąć odrzucenie, a „bez RAW” dodać plik ARW do " +
      `${noRaw === 1 ? "zdjęcia skopiowanego" : "zdjęć skopiowanych"} bez niego.`,
    duplicates: (n) =>
      `${n} ${plPlural(n, "plik jest", "pliki są", "plików jest")} na karcie więcej niż raz ` +
      "(ta sama zawartość w innym folderze), więc " +
      (n === 1 ? "pojawia się i jest kopiowany tylko raz." : "każdy pojawia się i jest kopiowany tylko raz."),
    shared: (n) =>
      `Ten folder docelowy jest wspólny z ${n} ${plPlural(n, "innym komputerem", "innymi komputerami", "innymi komputerami")}: ` +
      "to, co tam skopiowano lub odrzucono, jest pomijane także tutaj. Jeśli dwie osoby skopiują " +
      "to samo zdjęcie, zanim folder się zsynchronizuje, znajdzie się w nim dwa razy. Nic nie przepadnie.",
    unreadable: (n) =>
      `Pominięto ${n} ${plPlural(n, "plik lub folder, którego", "pliki lub foldery, których", "plików lub folderów, których")} nie udało się odczytać`,
    leftOut: {
      link: "to link, przeskanuj folder, do którego prowadzi",
      "odd name": "nazwa ma znaki, których aplikacja nie odczyta",
    },
    total: "Wszystkie zdjęcia",
    pairs: "Pary JPG+ARW",
    jpgOnly: "Tylko JPG",
    arwOnly: "Tylko ARW",
    videosMp4: "Filmy (MP4)",
    nothingNew: "Nic nowego: wszystko tutaj zostało już skopiowane lub odrzucone we wcześniejszej sesji.",
    noFiles: "W wybranym folderze nie znaleziono plików JPG/ARW/MP4.",
    name: "Nazwa",
    folder: "Folder",
    video: "Film",
  },
  report: {
    title: "Raport ze zdjęć",
    fromExif: (n) => `na podstawie EXIF z ${n} ${zZdjec(n)}`,
    slower: "czas dłuższy niż 1/60 s",
    slowest: (shutter) => `najdłuższy ${shutter}`,
    notAvailable: "b.d.",
    highestIso: "najwyższe ISO",
    atIsoMax: (n) => `${n} ${zdjec(n)} przy tym ISO`,
    bursts: (n) => plPlural(n, "seria", "serie", "serii"),
    framesInBursts: (n) => `${n} ${plPlural(n, "klatka", "klatki", "klatek")} w seriach`,
    overexposed: (n) => plPlural(n, "prześwietlone", "prześwietlone", "prześwietlonych"),
    checked: (done, total) => `sprawdzono ${done}/${total}`,
    allChecked: "sprawdzono wszystkie",
    unknownLens: "Nieznany obiektyw",
    mostly: (f) => `zwykle f/${f}`,
    opensTo: (f) => `jasność f/${f}`,
    allGood: "Ekspozycja w tych zdjęciach wygląda w porządku.",
    tips: {
      isoLimit: {
        title: (isoMax) => `Podnieś limit Auto ISO powyżej ${isoMax}`,
        detail: (count, pct, isoMax, slow) =>
          `${count} ${zdjec(count)} (${pct}%) ${plPlural(count, "ma", "mają", "ma")} dokładnie ISO ${isoMax}, ` +
          `a ${slow} z nich ${plPlural(slow, "ma", "mają", "ma")} czas dłuższy niż 1/60 s: aparat doszedł ` +
          "do limitu ISO i zamiast tego wydłużył czas naświetlania. Limit 3200-6400 pozwoli zachować " +
          "ostre twarze, a dodatkowy szum w internecie nie przeszkadza.",
      },
      motionBlur: {
        title: () => "Uważaj na poruszone zdjęcia",
        detail: (count, pct, slowest) =>
          `${count} ${zdjec(count)} (${pct}%) zrobiono z czasem dłuższym niż 1/30 s, ` +
          `najdłuższy wyniósł ${slowest}. Stabilizacja uspokaja aparat, ale nie ludzi. Gdy ktoś ` +
          "się rusza, ustaw 1/125 s (preselekcja czasu, tryb S) i pozwól ISO rosnąć.",
      },
      openLens: {
        title: (lens) => `Otwieraj szerzej przysłonę w obiektywie ${lens}`,
        detail: (maxAperture, medianF, stops, slow, count) =>
          `Ma jasność f/${maxAperture}, a używano go przy około f/${medianF.toFixed(1)} ` +
          `(o ${plNum(stops, 1)} EV mniej światła), przy czym ${slow} z jego ${count} ${zZdjec(count)} ` +
          `${plPlural(slow, "miało", "miały", "miało")} czas dłuższy niż 1/60 s. ` +
          `We wnętrzach f/${maxAperture}-2.8 da krótszy czas.`,
      },
      clipping: {
        title: () => "Przepalone światła",
        detail: (overexposed, analysed) =>
          `${overexposed} z ${analysed} ${zZdjec(analysed)} ${plPlural(overexposed, "ma", "mają", "ma")} ` +
          "ponad 5% przepalonych pikseli. Przy jasnych ekranach i oknach spróbuj korekty " +
          "ekspozycji -0,7 EV albo włącz zebrę.",
      },
    },
  },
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
    arrows: "Strzałki w widoku pojedynczym",
    decide: "Decydują",
    keep: "zaakceptuj",
    reject: "odrzuć",
    move: "Przechodzą",
    next: "następne",
    previous: "poprzednie",
    decideWith: "decydujesz klawiszami",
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
    clearUnavailable: "Dostępne na ekranie startowym i w podsumowaniu",
    clearing: "Czyszczę…",
    clear: "Wyczyść",
    faces: "Twarze",
    detectFaces: "Licz twarze na podglądach w tle",
    groupFrom: "Podpowiadaj Grupowe od",
    groupAfter: "twarzy",
    facesHint:
      "Liczba twarzy to przybliżona liczba osób, dobra dla ujęć od strony sceny. Z tyłu sali widać same głowy i twarzy znajdzie się mało. Nic nie trafia do Grupowych bez Twojego potwierdzenia (Y).",
    editor: "Edytor zdjęć",
    editorDefault: "Domyślny program systemu dla każdego pliku",
    editorProgram: (path) => `Program: ${path}`,
    editorPick: "Wybierz program…",
    editorReset: "Użyj domyślnego",
    editorHint:
      "O otwiera w nim skopiowane zdjęcia: ARW, jeśli było kopiowane, inaczej JPG. Affinity ze Sklepu Microsoft nie ma pliku programu do wskazania: zostaw domyślny i ustaw w Windows otwieranie plików ARW w Affinity.",
  },
  update: {
    failed: (err) => `Aktualizacja nie powiodła się: ${err}`,
    installing: (version) => `Instaluję fotocull ${version}`,
    available: (current) => `jest już dostępny (masz ${current}).`,
    later: "Później",
    tryAgain: "Spróbuj ponownie",
    install: "Zaktualizuj i uruchom ponownie",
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
