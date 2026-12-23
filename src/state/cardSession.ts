import type { Card } from "../lib/cards";
import { folderProblem } from "../lib/folders";
import type { Folders } from "./folderChoice";
import type { Phase } from "./appStore";

/** A source to scan as soon as both folders are checked. */
export interface Wanted {
  path: string;
  /** Id of the card when the app chose it by itself. */
  auto: string | null;
}

/**
 * What the Card step remembers about cards while the app runs. It outlives the
 * step's view, so coming back from Choose never starts a scan again.
 */
export interface CardSession {
  /** Cards that don't start a scan by themselves (any more). */
  seen: Set<string>;
  /** Cards scanned to the end and not taken out since. */
  finished: Set<string>;
  /** The card of the last scan; null for a folder, undefined when not known. */
  scanned: Card | null | undefined;
  /** The scan all this is about, by `scanCount`. */
  scan: number;
  /** The scan's end was not yet checked against the cards connected. */
  fresh: boolean;
  /** The card was taken out before everything on it was read. */
  cut: boolean;
  wanted: Wanted | null;
  /** The source folder picked by hand in this run. */
  picked: string | null;
}

export function newCardSession(): CardSession {
  return { seen: new Set(), finished: new Set(), scanned: null, scan: 0, fresh: false, cut: false, wanted: null, picked: null };
}

/** The card a folder is on, or null. */
export function cardOf(path: string | null, cards: Card[]): Card | null {
  const under = (root: string) =>
    path === root || (!!path && path.startsWith(/[\\/]$/.test(root) ? root : root + (root.includes("\\") ? "\\" : "/")));
  return cards.find((c) => under(c.path)) ?? null;
}

/** The card of the last scan isn't connected. */
export function isGone(s: CardSession, cards: Card[] | null): boolean {
  return !!s.scanned && !!cards && !cards.some((c) => c.id === s.scanned!.id);
}

/** Scan number `scan`, of `source`, began (or is over already); `cards` is null
 * when they aren't known yet. Told again about the same scan, it does nothing. */
export function scanBegan(s: CardSession, scan: number, source: string | null, cards: Card[] | null) {
  if (s.scan === scan) return;
  s.scan = scan;
  if (cards) s.scanned = cardOf(source, cards);
  // "Scan again" in Done: the card of the last scan, if it was that one.
  else if (!s.scanned || !cardOf(source, [s.scanned])) s.scanned = undefined;
  if (s.scanned) s.seen.add(s.scanned.id);
  s.fresh = true;
  s.cut = false;
  s.wanted = null;
}

/**
 * Take in the list of connected cards. `failed`: the scan ended with an error
 * or with files it couldn't read. Returns what has to happen: stop the scan
 * ("cancel"), or drop its result ("drop"), because the card went away before
 * it was read.
 */
export function cardsChanged(
  s: CardSession,
  cards: Card[],
  now: { phase: Phase; source: string | null; failed: boolean },
): "cancel" | "drop" | null {
  const here = new Set(cards.map((c) => c.id));
  const { phase } = now;
  if (s.wanted?.auto && (cards.length !== 1 || !here.has(s.wanted.auto))) s.wanted = null;
  if (s.scanned === undefined) {
    s.scanned = cardOf(now.source, cards);
    if (s.scanned) s.seen.add(s.scanned.id);
  }
  const card = s.scanned;
  const gone = isGone(s, cards);

  if (phase === "scanning") {
    if (!card || !gone || s.cut) return null;
    s.cut = true;
    s.seen.delete(card.id);
    return "cancel";
  }

  let act: "drop" | null = null;
  if (s.fresh) {
    s.fresh = false;
    if (card && now.failed && (gone || s.cut)) {
      s.cut = true;
      s.seen.delete(card.id);
      if (phase === "scanned") act = "drop";
    } else if (card && phase === "scanned") {
      s.cut = false;
      if (card.path === now.source) s.finished.add(card.id);
    }
  }
  if (phase === "setup") {
    // Taken out while waiting for a card: the next time it is a new one.
    for (const set of [s.seen, s.finished]) for (const id of set) if (!here.has(id)) set.delete(id);
  }
  return act;
}

/** The result of the scan waits for a look at the cards: files are missing from it, and
 * the card may have been taken out. */
export function isSettling(s: CardSession, failed: boolean): boolean {
  return s.fresh && s.scanned !== null && (failed || s.cut);
}

/** The card whose scan starts by itself now, or null. */
export function autoCard(
  s: CardSession,
  cards: Card[] | null,
  now: { phase: Phase; folders: Folders; busy: boolean },
): Card | null {
  if (now.phase !== "setup" || now.busy || s.wanted || cards?.length !== 1 || s.seen.has(cards[0].id)) return null;
  const { path, status } = now.folders.dest;
  if (!path) return null;
  const problem = status && folderProblem("dest", status);
  // An overlap is with the source picked before, not with this card.
  return problem && problem !== "overlap" ? null : cards[0];
}

/** The scan asked for can't start: its source can't be used. */
export function wantedFails(s: CardSession, { source, checking }: Folders): boolean {
  return (
    !!s.wanted && !checking && source.path === s.wanted.path && !!source.status && folderProblem("source", source.status) !== null
  );
}
