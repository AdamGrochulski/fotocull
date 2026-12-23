import { enPlural, plPlural, type Shape } from "../plural";

/** Review complete, and opening photos in an editor. */
export const en = {
  keys: {
    undo: "Undo",
    grid: "Grid",
    finish: "Finish",
    copy: "Copy",
    back: "Back",
  },
  done: {
    title: "Review complete",
    reviewed: (n: number) => `Reviewed all ${n} ${enPlural(n, "photo", "photos")}.`,
    accepted: "Accepted",
    rejected: "Rejected",
    withArw: "With ARW",
    renamed: "Renamed",
    /** Around the destination folder: "...copied to <folder> and recorded...". */
    noteBefore: "Accepted photos will be copied to",
    noteAfter: "and recorded in the manifest. The source is never touched.",
    backToLast: "Back to last photo",
    lookOver: "Look over in grid",
    finish: "Finish",
    finishTitle: "Nothing left to copy: finish the session",
    copyN: (n: number) => `Copy ${n} accepted`,
    copyTitle: "Copy accepted",
    videos: (n: number) =>
      `Includes ${n} accepted ${enPlural(n, "video", "videos")} from the Videos tab.`,
    copyingJob: "Copying",
  },
  /** Opening copied photos in an external editor (O). */
  editor: {
    key: "Open in editor",
    button: "Editor",
    buttonTitle: "Open the selected photos in the photo editor: the ARW when it was copied, otherwise the JPG (O)",
    confirm: (n: number) => `Open ${n} photos in the editor?`,
    notCopied: (n: number, opened: number) =>
      `${n} ${enPlural(n, "photo isn't", "photos aren't")} in the destination yet${opened ? `, ${opened} opened` : ""}. Only copied photos open in the editor.`,
  },
};

export const pl: Shape<typeof en> = {
  keys: {
    undo: "Cofnij",
    grid: "Siatka",
    finish: "Zakończ",
    copy: "Kopiuj",
    back: "Wróć",
  },
  done: {
    title: "Przegląd zakończony",
    reviewed: (n) => `Przejrzano ${n} ${plPlural(n, "zdjęcie", "zdjęcia", "zdjęć")}.`,
    accepted: "Zaakceptowane",
    rejected: "Odrzucone",
    withArw: "Z ARW",
    renamed: "Z nową nazwą",
    noteBefore: "Zaakceptowane zdjęcia zostaną skopiowane do",
    noteAfter: "i zapisane w manifeście. Źródło zostaje nietknięte.",
    backToLast: "Wróć do ostatniego zdjęcia",
    lookOver: "Przejrzyj w siatce",
    finish: "Zakończ",
    finishTitle: "Nie ma nic do skopiowania: zakończ sesję",
    copyN: (n) => `Kopiuj zaakceptowane (${n})`,
    copyTitle: "Kopiuj zaakceptowane",
    videos: (n) =>
      `W tym ${n} ${plPlural(n, "zaakceptowany film", "zaakceptowane filmy", "zaakceptowanych filmów")} z zakładki Filmy.`,
    copyingJob: "Kopiowanie",
  },
  editor: {
    key: "Otwórz w edytorze",
    button: "Edytor",
    buttonTitle: "Otwórz zaznaczone zdjęcia w edytorze: ARW, jeśli było kopiowane, inaczej JPG (O)",
    confirm: (n) => `Otworzyć ${n} ${plPlural(n, "zdjęcie", "zdjęcia", "zdjęć")} w edytorze?`,
    notCopied: (n, opened) =>
      `${n} ${plPlural(n, "zdjęcia", "zdjęć", "zdjęć")} nie ma jeszcze w folderze docelowym${opened ? `, otwarto ${opened}` : ""}. W edytorze otwierają się tylko skopiowane zdjęcia.`,
  },
};
