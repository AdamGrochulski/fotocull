import { useEffect, useReducer, useRef, useState } from "react";
import { watchCards, type Card } from "../../lib/cards";
import { pickDirectory } from "../../lib/fs";
import { askFirst } from "../../lib/ask";
import { useAppState } from "../../state/appStore";
import { autoCard, cardsChanged, isGone, isSettling, scanBegan, wantedFails } from "../../state/cardSession";
import { useT } from "../../i18n";
import type { FolderRole } from "../../types/fs";
import { folderName } from "./names";

/** The Card step's state: the cards connected, and what may be scanned when.
 * The rules are in `state/cardSession.ts`. */
export function useCardStep() {
  const app = useAppState();
  const { phase, folders, sourceDir, scanCount, cardSession: session } = app;
  const t = useT();
  /** Null until the first check. */
  const [cards, setCards] = useState<Card[] | null>(null);
  // The session is changed in place.
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const failed = !!app.scanError || app.unreadable.length > 0;
  const copying = app.copyStage === "copying";
  const latest = useRef({ app, cards, failed });
  latest.current = { app, cards, failed };

  const scanning = phase === "scanning";
  // By number: a short scan can be over before "scanning" was ever drawn.
  useEffect(() => scanBegan(session, scanCount, sourceDir, latest.current.cards), [scanCount]);

  // Watching anew when a scan begins and ends gives a check right then: a card
  // taken out just before the end must not leave half a result behind.
  useEffect(
    () =>
      watchCards((list) => {
        const { app, failed } = latest.current;
        const act = cardsChanged(session, list, { phase: app.phase, source: app.sourceDir, failed });
        setCards(list);
        redraw();
        if (act === "cancel") app.cancelScan();
        if (act === "drop") app.resetToSetup();
      }),
    [scanning, scanCount],
  );

  // A source waits only while this step is on the screen.
  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
      session.wanted = null;
    };
  }, []);

  /** Scan `path` once both folders are checked. A scan running now stops. */
  function want(path: string, card: Card | null, auto = false) {
    const { app, cards } = latest.current;
    // Whatever is connected now was passed over or is being scanned.
    for (const c of cards ?? []) session.seen.add(c.id);
    session.wanted = { path, auto: auto && card ? card.id : null };
    if (!auto) session.picked = path;
    void app.chooseFolder("source", path, !!card);
    if (app.phase === "scanning") app.cancelScan();
    redraw();
  }

  useEffect(() => {
    const { wanted } = session;
    if (wantedFails(session, folders)) {
      session.wanted = null;
      redraw();
    } else if (wanted) {
      if (!copying && !scanning && app.canProceed && folders.source.path === wanted.path) {
        session.wanted = null;
        void app.startScan();
      }
    } else {
      const card = autoCard(session, cards, { phase, folders, busy: app.loading || copying });
      if (card) want(card.path, card, true);
    }
  });

  /** Another destination hides what was kept for this one: ask when it isn't
   * copied yet. */
  async function mayChangeDest(path: string): Promise<boolean> {
    const { destDir, pendingCopies, tally } = latest.current.app;
    // No tally: the decisions aren't of the last scan.
    if (!destDir || path === destDir || !tally || pendingCopies === 0) return true;
    const { message, ok, cancel } = t.card.changeDest;
    try {
      return await askFirst(message(folderName(destDir)), ok, cancel);
    } catch (err) {
      console.error("Cannot ask before changing the destination:", err);
      return false;
    }
  }

  // From a folder window that may have been open for a while, so by the
  // latest state: a card may have started its scan behind it.
  async function choose(role: FolderRole, path: string) {
    if (role === "source") {
      want(path, latest.current.cards?.find((c) => c.path === path) ?? null);
      return;
    }
    if (!(await mayChangeDest(path)) || !shown.current) return;
    const { app } = latest.current;
    const { phase, sourceDir } = app;
    // The destination the scan on the screen is for.
    const dest = phase === "scanning" ? app.folders.dest.path : app.destDir;
    void app.chooseFolder("dest", path);
    // What is new on the card depends on the destination, so look again.
    if (phase === "setup" || !sourceDir) return;
    if (path !== dest) want(sourceDir, session.scanned?.path === sourceDir ? session.scanned : null);
    else if (session.wanted) {
      session.wanted = null;
      redraw();
    }
  }

  async function pick(role: FolderRole) {
    const path = await pickDirectory(role === "source" ? t.card.pickSource : t.card.pickDest);
    if (path && shown.current) await choose(role, path);
  }

  return {
    cards,
    session,
    copying,
    choose,
    pick,
    /** The card of the result shown isn't connected. */
    gone: isGone(session, cards),
    settling: phase === "scanned" && (session.scan !== scanCount || isSettling(session, failed)),
  };
}

export type CardStepState = ReturnType<typeof useCardStep>;
