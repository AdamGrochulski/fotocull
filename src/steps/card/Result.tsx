import { useMemo } from "react";
import { folderProblem } from "../../lib/folders";
import { useKeymap } from "../../shell/keymap";
import { useAppState } from "../../state/appStore";
import { cardOf } from "../../state/cardSession";
import { useLang, useT } from "../../i18n";
import type { FolderRole } from "../../types/fs";
import { Button } from "../../ui/Button";
import { DestLine } from "./DestLine";
import { FolderProblem } from "./FolderProblem";
import { cardTitle, folderName } from "./names";
import { Notes } from "./Notes";
import { Peek } from "./Peek";
import { daysOf } from "./summary";
import type { CardStepState } from "./useCardStep";

/** The one main action after a scan, or null when there is nothing at all. */
function useMain(isNew: boolean): { label: string; run: () => void } | null {
  const { photos, tally, decisions, videoDecisions, startReview, showChoose, showDone } = useAppState();
  const t = useT().card;
  if (!isNew) return photos.length > 0 ? { label: t.showInGrid, run: () => showChoose() } : null;
  if (!tally) return { label: t.start, run: startReview };
  if (tally.left === 0) return { label: t.toDone, run: showDone };
  const begun = decisions.some(Boolean) || videoDecisions.some(Boolean);
  return { label: begun ? t.back : t.start, run: () => showChoose() };
}

/** After a scan: what is new on the card, and on to choosing. */
export function Result({ step, onChange }: { step: CardStepState; onChange: (role: FolderRole) => void }) {
  const { photos: listed, earlier, videos, filteredOut, filteredOutVideos, sourceDir, destDir, folders } = useAppState();
  const t = useT();
  const tc = t.card;
  const lang = useLang();
  const { session, cards, copying, gone, choose } = step;
  const { scanned } = session;

  // Photos from earlier sessions are only in the grid.
  const photos = useMemo(() => listed.filter((p) => !(p.hash && earlier[p.hash])), [listed, earlier]);
  const days = useMemo(() => daysOf(photos, lang), [photos, lang]);
  const isNew = photos.length > 0 || videos.length > 0;
  const skipped = filteredOut + filteredOutVideos > 0;
  const hint = Object.values(earlier).some((s) => s === "rejected" || s === "noRaw") ? tc.leftOutHint : undefined;

  const main = useMain(isNew);
  useKeymap(main ? [{ keys: ["Enter"], run: main.run, hint: { label: main.label } }] : [], tc.step);

  // A folder picked now that can't be used: the result stays as it was.
  const { source, dest } = folders;
  const sourceProblem = source.status && folderProblem("source", source.status);
  const destProblem = dest.status && folderProblem("dest", dest.status);
  const busy = copying ? { disabled: true, title: tc.waitForCopy } : {};
  const other = cards?.find((c) => (scanned ? c.id !== scanned.id : !cardOf(sourceDir, [c])));

  return (
    <>
      <Peek photos={isNew ? photos : listed} />
      <h1 className="card-title">
        {scanned && scanned.path === sourceDir ? cardTitle(t, scanned) : folderName(sourceDir ?? "")}
      </h1>
      <p className="card-text">
        {isNew
          ? tc.found(photos.length, videos.length, days)
          : skipped
            ? <span title={hint}>{tc.nothingNew(filteredOut, filteredOutVideos)}</span>
            : tc.empty}
        {isNew && skipped && <span title={hint}> {tc.leftOut(filteredOut, filteredOutVideos)}</span>}
      </p>

      <div className="card-actions">
        {main && (
          <Button variant="main" size="l" keys="Enter" onClick={main.run}>
            {main.label}
          </Button>
        )}
        <Button size="l" variant={main ? "quiet" : "main"} onClick={() => onChange("source")} {...busy}>
          {tc.otherFolder}
        </Button>
      </div>

      {session.wanted && folders.checking && (
        <p className="card-text" role="status">
          {tc.folder.checking}
        </p>
      )}
      {source.path && sourceProblem && !gone && <FolderProblem path={source.path} problem={sourceProblem} />}
      {dest.path && destProblem && <FolderProblem path={dest.path} problem={destProblem} />}
      {gone && (
        <p className="card-problem" role="alert">
          {tc.gone}
        </p>
      )}
      {other && (
        <p className="card-text" role="status">
          {tc.another(cardTitle(t, other))}{" "}
          <Button variant="link" onClick={() => choose("source", other.path)} {...busy}>
            {tc.scanIt}
          </Button>
        </p>
      )}
      <DestLine path={destDir} card={!!scanned} disabled={copying} onChange={() => onChange("dest")} />
      <Notes photos={photos} />
    </>
  );
}
