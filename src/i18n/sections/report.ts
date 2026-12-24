import { enPlural, plPlural, type Shape } from "../plural";

/** Polish decimal comma ("1,7"). */
const plNum = (x: number, digits: number) => x.toFixed(digits).replace(".", ",");

/** The shoot report. */
export const en = {
  fromExif: (n: number) => `From the EXIF of ${n} ${enPlural(n, "photo", "photos")}`,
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
  /** No tip below, and so no figure in red above. */
  noTips: "No tips for next time.",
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
};

const zdjec = (n: number) => plPlural(n, "zdjęcie", "zdjęcia", "zdjęć");
/** "z 40 zdjęć" (genitive). */
const zZdjec = (n: number) => plPlural(n, "zdjęcia", "zdjęć", "zdjęć");

export const pl: Shape<typeof en> = {
  fromExif: (n) => `Na podstawie EXIF z ${n} ${zZdjec(n)}`,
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
  noTips: "Brak wskazówek na następny raz.",
  tips: {
    isoLimit: {
      title: (isoMax) => `Podnieś limit Auto ISO powyżej ${isoMax}`,
      detail: (count, pct, isoMax, slow) =>
        `${count} ${zdjec(count)} (${pct}%) ${plPlural(count, "ma", "mają", "ma")} dokładnie ISO ${isoMax}, ` +
        `a ${slow} z nich ${plPlural(slow, "ma", "mają", "ma")} czas dłuższy niż 1/60 s: aparat doszedł ` +
        "do limitu ISO i zamiast tego wydłużył czas naświetlania. Limit 3200-6400 pozwoli zachować " +
        "ostre twarze, a dodatkowy szum nie przeszkadza w internecie.",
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
};
