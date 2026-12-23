import type { Card } from "../../lib/cards";
import { folderNote } from "../../lib/folders";
import { useAppState } from "../../state/appStore";
import { useSettings } from "../../state/settings";
import type { FolderRole } from "../../types/fs";
import type { IconName } from "../../components/Icon";
import { useT } from "../../i18n";
import { cardTitle, folderName } from "./names";

/** A folder to choose with one click. */
export interface FolderRow {
  path: string;
  name: string;
  icon: IconName;
  /** On the right: which one it is, or what is wrong with it. */
  note?: string;
  error?: boolean;
}

/** The connected cards as rows. */
export function useCardRows(cards: Card[] | null): FolderRow[] {
  const t = useT();
  const { folders, cardSession } = useAppState();
  return (cards ?? []).map((card) => {
    const { path, status } = folders.source;
    const note = path === card.path ? folderNote("source", status) : "ok";
    const error = note !== "ok" && note !== "checking";
    return {
      path: card.path,
      name: cardTitle(t, card),
      icon: "card",
      note: note !== "ok" ? t.card.folder[note] : cardSession.finished.has(card.id) ? t.card.scanned : undefined,
      error,
    };
  });
}

/** What can be chosen for a role without the system's window: the cards (as
 * the source), the last folder and the recent ones. */
export function useFolderRows(role: FolderRole, cards: Card[] | null): FolderRow[] {
  const t = useT();
  const { folders, cardSession } = useAppState();
  const { settings } = useSettings();
  const cardRows = useCardRows(role === "source" ? cards : null);
  const { path: last, status } = folders[role];
  const recent = role === "source" ? settings.recentSources : settings.recentDests;

  const taken = new Set(cardRows.map((r) => r.path));
  // A card that went away isn't a folder to offer.
  if (role === "source" && cardSession.scanned) taken.add(cardSession.scanned.path);
  const rows = [...cardRows];
  if (last && !taken.has(last)) {
    const note = folderNote(role, status);
    const fine = note === "ok" || note === "untested";
    rows.push({
      path: last,
      name: folderName(last),
      icon: "folder",
      note: fine ? t.card.last : t.card.folder[note],
      error: !fine && note !== "checking",
    });
  }
  for (const path of recent) {
    if (path !== last && !taken.has(path)) rows.push({ path, name: folderName(path), icon: "folder" });
  }
  return rows;
}
