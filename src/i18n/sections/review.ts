import { enPlural, plPlural, type Shape } from "../plural";

export const en = {
  /** Opening copied photos in an external editor (O). */
  editor: {
    key: "Open in editor",
    confirm: (n: number) => `Open ${n} photos in the editor?`,
    notCopied: (n: number, opened: number) =>
      `${n} ${enPlural(n, "photo isn't", "photos aren't")} in the destination yet${opened ? `, ${opened} opened` : ""}. Only copied photos open in the editor.`,
  },
};

export const pl: Shape<typeof en> = {
  editor: {
    key: "Otwórz w edytorze",
    confirm: (n) => `Otworzyć ${n} ${plPlural(n, "zdjęcie", "zdjęcia", "zdjęć")} w edytorze?`,
    notCopied: (n, opened) =>
      `${n} ${plPlural(n, "zdjęcia", "zdjęć", "zdjęć")} nie ma jeszcze w folderze docelowym${opened ? `, otwarto ${opened}` : ""}. W edytorze otwierają się tylko skopiowane zdjęcia.`,
  },
};
