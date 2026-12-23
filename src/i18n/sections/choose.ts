import { enPlural, plPlural, type Shape } from "../plural";

/** Step 2: single view, compare, videos. */
export const en = {
  step: "Choose",
  /** Beside the step: photos and clips without a decision. */
  left: (n: number) => `${n} left`,
  keep: "Keep",
  reject: "Reject",
  /** Names of the keys, in the menu and the list of shortcuts. */
  keys: {
    next: "Next, without deciding",
    previous: "Previous, without deciding",
    keepOnly: "Keep only this one of a burst",
    clear: "Clear the decision",
    raw: "RAW too",
    rename: "Rename",
    grid: "Grid",
    focus: "Focus",
    compare: "Compare side by side",
    histogram: "Histogram",
    clipping: "Clipping",
    actual: "100%",
    fit: "Whole photo",
    zoom: "Zoom",
    lockZoom: "Lock zoom",
    categories: "Categories of this photo",
    solo: "Photo only",
    toControls: "To the buttons",
    frame: "Photo",
    nextFrame: "Next photo",
    previousFrame: "Previous photo",
    syncZoom: "Zoom together",
    play: "Play or pause",
  },
  tools: {
    undoTitle: "Undo the last change (U)",
    gridTitle: "All photos in a grid (G)",
    focusTitle: "Mark sharp edges in green (P)",
  },
  nav: {
    previous: "Previous",
    next: "Next",
    moveTitle: (name: string, key: string) => `${name}, without deciding (${key})`,
    of: (n: number, total: number) => `${n} of ${total}`,
    /** In place of the number, for a photo from an earlier session. */
    earlier: "earlier",
  },
  /** The session line, read aloud and on hover. */
  line: {
    summary: (total: number, kept: number, rejected: number) =>
      `Session: ${kept} kept, ${rejected} rejected, ${total - kept - rejected} left of ${total}`,
    goTo: (n: number) => `Go to ${n}`,
  },
  name: {
    label: "New name",
    title: (name: string) => `Rename ${name} (N)`,
    renamedTitle: (name: string, original: string) => `${name}, was ${original} (N)`,
    savedAs: (name: string) => `Saved as ${name}`,
    unusable: "Not a usable name, the original stays",
    carried: "from this burst",
    carriedTitle: "Name and RAW choice of the previous frame. Click to drop them here",
  },
  info: {
    overexposed: "Overexposed",
    underexposed: "Underexposed",
    clippedTitle: (over: number, under: number) => `Clipped highlights ${pct(over)}, shadows ${pct(under)}`,
    byTime: (name: string) => `${name}, by time`,
  },
  burst: {
    title: (n: number) => `Burst, ${n} ${enPlural(n, "frame", "frames")}`,
    only: "Only this one",
    onlyTitle: "Keep this frame, reject the rest of the burst",
    frame: (n: number, name: string, kind?: "accept" | "reject") =>
      `Frame ${n}, ${name}${kind ? (kind === "accept" ? ", kept" : ", rejected") : ""}`,
  },
  raw: { title: "Copy the RAW too (R)" },
  /** A photo whose decision can't change here. */
  final: {
    copied: "Copied",
    copying: "Copying...",
    copiedEarlier: "Copied earlier",
    rejected: "Rejected earlier",
    restore: "Restore",
    restoreTitle: "Back to the photos without a decision",
    keep: "Keep",
    keepTitle: "Restore and keep",
    noRaw: "Copied without RAW",
    addRaw: "Add RAW",
    addRawTitle: "Copy its RAW with the next copy",
    rawQueued: "RAW added",
  },
  /** Choosing frames to compare. */
  pick: {
    nearby: "Photos to compare",
    hint: (max: number) => `Choose up to ${max} photos on the right`,
    more: "Choose at least 2 photos",
    compare: (n: number) => `Compare ${n}`,
  },
  compare: {
    back: "Back",
    backTitle: "Back (Esc)",
    doneTitle: "On to the next photo (Enter)",
    sync: "Zoom together",
    syncTitle: "Zoom and move all photos together (S)",
    photo: (n: number, name: string) => `Photo ${n}, ${name}`,
  },
  /** In the photo's place. */
  stage: {
    rawOnly: "Only a RAW, no JPG to show.",
    rawOnlyKeep: "Keep copies the RAW.",
    failed: "This photo couldn't be shown.",
    retry: "Try again",
    retrying: "Trying...",
  },
  viewer: {
    photo: (name: string) => `Photo ${name}`,
    loading: "Preparing the photo...",
    fitTitle: "Whole photo (F)",
  },
  histogram: {
    label: "Histogram",
    shadows: "Black without detail",
    highlights: "White without detail",
    /** A share of pixels: "2.5%". */
    percent: (n: number) => pct(n),
  },
};

export const pl: Shape<typeof en> = {
  step: "Wybór",
  left: (n) => `zostało ${n}`,
  keep: "Zostaw",
  reject: "Odrzuć",
  keys: {
    next: "Następne, bez decyzji",
    previous: "Poprzednie, bez decyzji",
    keepOnly: "Zostaw tylko tę klatkę z serii",
    clear: "Wyczyść decyzję",
    raw: "Także RAW",
    rename: "Zmień nazwę",
    grid: "Siatka",
    focus: "Ostrość",
    compare: "Porównaj obok siebie",
    histogram: "Histogram",
    clipping: "Przepalenia",
    actual: "100%",
    fit: "Całe zdjęcie",
    zoom: "Powiększenie",
    lockZoom: "Zablokuj powiększenie",
    categories: "Kategorie tego zdjęcia",
    solo: "Samo zdjęcie",
    toControls: "Do przycisków",
    frame: "Zdjęcie",
    nextFrame: "Następne zdjęcie",
    previousFrame: "Poprzednie zdjęcie",
    syncZoom: "Wspólne powiększenie",
    play: "Odtwórz lub zatrzymaj",
  },
  tools: {
    undoTitle: "Cofnij ostatnią zmianę (U)",
    gridTitle: "Wszystkie zdjęcia w siatce (G)",
    focusTitle: "Zaznacz ostre krawędzie na zielono (P)",
  },
  nav: {
    previous: "Poprzednie",
    next: "Następne",
    moveTitle: (name, key) => `${name}, bez decyzji (${key})`,
    of: (n, total) => `${n} z ${total}`,
    earlier: "wcześniej",
  },
  line: {
    summary: (total, kept, rejected) =>
      `Sesja: zostawione ${kept}, odrzucone ${rejected}, bez decyzji ${total - kept - rejected}, razem ${total}`,
    goTo: (n) => `Przejdź do ${n}`,
  },
  name: {
    label: "Nowa nazwa",
    title: (name) => `Zmień nazwę ${name} (N)`,
    renamedTitle: (name, original) => `${name}, wcześniej ${original} (N)`,
    savedAs: (name) => `Zapisze się jako ${name}`,
    unusable: "Ta nazwa się nie nadaje, zostaje oryginalna",
    carried: "z tej serii",
    carriedTitle: "Nazwa i wybór RAW z poprzedniej klatki. Kliknij, żeby ich tu nie używać",
  },
  info: {
    overexposed: "Prześwietlone",
    underexposed: "Niedoświetlone",
    clippedTitle: (over, under) => `Przepalone światła ${plPct(over)}, zgniecione cienie ${plPct(under)}`,
    byTime: (name) => `${name}, według godziny`,
  },
  burst: {
    title: (n) => `Seria, ${n} ${plPlural(n, "klatka", "klatki", "klatek")}`,
    only: "Tylko ta z serii",
    onlyTitle: "Zostaw tę klatkę, odrzuć resztę serii",
    frame: (n, name, kind) =>
      `Klatka ${n}, ${name}${kind ? (kind === "accept" ? ", zostawiona" : ", odrzucona") : ""}`,
  },
  raw: { title: "Kopiuj też RAW (R)" },
  final: {
    copied: "Skopiowane",
    copying: "Kopiuję...",
    copiedEarlier: "Skopiowane wcześniej",
    rejected: "Odrzucone wcześniej",
    restore: "Przywróć",
    restoreTitle: "Z powrotem do zdjęć bez decyzji",
    keep: "Zostaw",
    keepTitle: "Przywróć i zostaw",
    noRaw: "Skopiowane bez RAW",
    addRaw: "Dodaj RAW",
    addRawTitle: "Skopiuj RAW przy następnym kopiowaniu",
    rawQueued: "RAW dodany",
  },
  pick: {
    nearby: "Zdjęcia do porównania",
    hint: (max) => `Wybierz do ${max} zdjęć po prawej`,
    more: "Wybierz co najmniej 2 zdjęcia",
    compare: (n) => `Porównaj ${n}`,
  },
  compare: {
    back: "Wróć",
    backTitle: "Wróć (Esc)",
    doneTitle: "Do następnego zdjęcia (Enter)",
    sync: "Zoom razem",
    syncTitle: "Powiększaj i przesuwaj wszystkie zdjęcia razem (S)",
    photo: (n, name) => `Zdjęcie ${n}, ${name}`,
  },
  stage: {
    rawOnly: "Tylko RAW, nie ma JPG do pokazania.",
    rawOnlyKeep: "Zostaw skopiuje RAW.",
    failed: "Nie udało się pokazać tego zdjęcia.",
    retry: "Spróbuj ponownie",
    retrying: "Próbuję...",
  },
  viewer: {
    photo: (name) => `Zdjęcie ${name}`,
    loading: "Przygotowuję zdjęcie...",
    fitTitle: "Całe zdjęcie (F)",
  },
  histogram: {
    label: "Histogram",
    shadows: "Czerń bez szczegółów",
    highlights: "Biel bez szczegółów",
    percent: (n) => plPct(n),
  },
};

/** One decimal: "2.5%". */
function pct(n: number): string {
  return `${n.toFixed(1)}%`;
}

/** Polish writes a decimal comma: "2,5%". */
function plPct(n: number): string {
  return `${n.toFixed(1).replace(".", ",")}%`;
}
