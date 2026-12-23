import type { Card } from "../../lib/cards";
import { baseName } from "../../lib/paths";
import type { Dict } from "../../i18n";

/** "Card SONY_A6000", or "SD card (E:)" for one without a label. */
export function cardTitle(t: Dict, card: Card): string {
  return card.label ? t.card.name(card.label) : t.card.noLabel(baseName(card.path) || card.path);
}

/** A folder by its own name; a drive by its path. */
export function folderName(path: string): string {
  return baseName(path) || path;
}
