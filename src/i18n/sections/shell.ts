import type { Shape } from "../plural";

/** The frame around every step: menu, shortcuts, errors. */
export const en = {
  steps: "Steps",
  /** The switch after the steps, when the card has clips. */
  media: "Show",
  photos: "Photos",
  videos: "Videos",
  menu: "More",
  copying: "Copying",
  copyingTitle: "Go to the copy",
  shootReport: "Shoot report",
  /** In place of the report. */
  noReport: "Too few photos with camera data for a report.",
  shortcuts: "All shortcuts",
  close: "Close",
  /** Only the photo is shown: the way back, for a moment. */
  solo: "Tab or Esc brings the bars back",
  /** Headings in the list of shortcuts: where the keys work. */
  keymaps: {
    choose: "Choosing",
    grid: "Grid",
    compare: "Compare",
    videos: "Videos",
    done: "Done",
    everywhere: "Everywhere",
  },
  /** Groups of the menu and of the list of shortcuts. */
  groups: { view: "View", photo: "Photo" },
  /** Keys that are read aloud or written in words. */
  keyNames: {
    Space: "Space",
    ArrowLeft: "Left arrow",
    ArrowRight: "Right arrow",
    ArrowUp: "Up arrow",
    ArrowDown: "Down arrow",
  },
  crash: {
    title: "Something went wrong here",
    saving: "Saving your decisions...",
    saved: "Your decisions are saved.",
    again: "Try again",
    card: "Back to the card",
    restart: "Start again",
  },
};

export const pl: Shape<typeof en> = {
  steps: "Kroki",
  media: "Pokaż",
  photos: "Zdjęcia",
  videos: "Filmy",
  menu: "Więcej",
  copying: "Kopiuję",
  copyingTitle: "Przejdź do kopiowania",
  shootReport: "Raport z sesji",
  noReport: "Za mało zdjęć z danymi aparatu na raport.",
  shortcuts: "Wszystkie skróty",
  close: "Zamknij",
  solo: "Tab lub Esc przywraca paski",
  keymaps: {
    choose: "Wybieranie",
    grid: "Siatka",
    compare: "Porównanie",
    videos: "Filmy",
    done: "Gotowe",
    everywhere: "Wszędzie",
  },
  groups: { view: "Widok", photo: "Zdjęcie" },
  keyNames: {
    Space: "Spacja",
    ArrowLeft: "Strzałka w lewo",
    ArrowRight: "Strzałka w prawo",
    ArrowUp: "Strzałka w górę",
    ArrowDown: "Strzałka w dół",
  },
  crash: {
    title: "Coś tu poszło nie tak",
    saving: "Zapisuję decyzje...",
    saved: "Twoje decyzje są zapisane.",
    again: "Spróbuj ponownie",
    card: "Wróć do karty",
    restart: "Zacznij od nowa",
  },
};
