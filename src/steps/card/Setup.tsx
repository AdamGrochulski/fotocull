import { folderProblem } from "../../lib/folders";
import { useAppState } from "../../state/appStore";
import { useT } from "../../i18n";
import type { FolderRole } from "../../types/fs";
import { Logo } from "../../shell/Logo";
import { Button } from "../../ui/Button";
import { DestLine } from "./DestLine";
import { FolderProblem } from "./FolderProblem";
import { FolderRows } from "./FolderRows";
import { cardTitle, folderName } from "./names";
import type { CardStepState } from "./useCardStep";
import { useCardRows, useFolderRows } from "./useFolderRows";

/** Before a scan: which card or folder, and where kept photos go. */
export function Setup({ step, onChange }: { step: CardStepState; onChange: (role: FolderRole) => void }) {
  const { folders, loading, scanError } = useAppState();
  const t = useT();
  const tc = t.card;
  const { cards, session, copying, choose, pick } = step;
  const { source, dest } = folders;
  const cardRows = useCardRows(cards);
  // A missing folder from last time is no news: most likely it was a card.
  const folderRows = useFolderRows("source", cards).filter(
    (r) => r.icon === "folder" && !(r.path === source.path && source.status?.exists === false && source.path !== session.picked),
  );

  const destProblem = dest.status && folderProblem("dest", dest.status);
  const needDest = !loading && (!dest.path || !!destProblem);
  const one = cards?.length === 1 ? cards[0] : null;
  const wanted = session.wanted?.path;
  const wantedCard = cards?.find((c) => c.path === wanted);
  // One card that wasn't scanned to the end: it is what this step is about.
  const card = wantedCard ?? (one && !wanted && !session.finished.has(one.id) ? one : null);
  const hasSource = !!card || !!wanted;
  const listCards = !card && cardRows.length > 0;
  // Of the source picked, when no row below says it.
  const sourceProblem =
    card && (source.path === card.path || source.path === session.picked) && source.status
      ? folderProblem("source", source.status)
      : null;
  const disabled = copying ? { disabled: true, title: tc.waitForCopy } : {};

  const title = card
    ? cardTitle(t, card)
    : wanted
      ? folderName(wanted)
      : cards && cards.length > 1
        ? tc.several
        : needDest && cards
          ? tc.first
          : !cards || loading
            ? tc.looking
            : cards.length === 1
              ? tc.next
              : tc.none;

  const text = needDest
    ? hasSource || (cards && cards.length > 1)
      ? tc.firstThenScan
      : tc.firstText
    : hasSource
      ? folders.checking || wanted
        ? tc.folder.checking
        : sourceProblem && source.path === card?.path
          ? null
          : tc.ready
      : cards && cards.length > 1
        ? null
        : session.cut
          ? null
          : tc.noneText;

  return (
    <>
      {/* Nothing to scan yet: the app's name opens the screen. */}
      {!hasSource && !listCards && <Logo size="card" />}
      <h1 className="card-title">{title}</h1>
      {session.cut && (
        <p className="card-problem" role="alert">
          {cards?.length ? tc.cutBack : tc.cut}
        </p>
      )}
      {scanError && !session.cut && (
        <p className="card-problem" role="alert">
          {tc.scanError(scanError)}
        </p>
      )}
      {source.path && sourceProblem && <FolderProblem path={source.path} problem={sourceProblem} />}
      {dest.path && destProblem ? (
        <FolderProblem path={dest.path} problem={destProblem} />
      ) : (
        text && <p className="card-text">{text}</p>
      )}
      {listCards && <FolderRows label={tc.several} rows={cardRows} {...disabled} onChoose={(p) => choose("source", p)} />}

      <div className="card-actions">
        {needDest ? (
          <Button variant="main" size="l" onClick={() => onChange("dest")} {...disabled}>
            {dest.path ? tc.chooseOther : tc.chooseDest}
          </Button>
        ) : (
          card && (
            <Button
              variant="main"
              size="l"
              onClick={() => choose("source", card.path)}
              disabled={!!wanted || copying}
              title={disabled.title}
            >
              {tc.scan}
            </Button>
          )
        )}
        <Button
          size="l"
          variant={needDest || card || listCards ? "quiet" : "main"}
          // The folders known are listed below, unless a card has the page.
          outline={listCards && !needDest}
          onClick={() => (card ? onChange("source") : void pick("source"))}
          {...disabled}
        >
          {needDest ? tc.notACard : card || listCards ? tc.otherFolder : tc.chooseFolder}
        </Button>
      </div>

      {!card && folderRows.length > 0 && (
        <section className="card-recent">
          <h2>{tc.recent}</h2>
          <FolderRows label={tc.recent} rows={folderRows} {...disabled} onChoose={(p) => choose("source", p)} />
        </section>
      )}
      {!needDest && !loading && (
        <DestLine path={dest.path} card={!wanted || !!card} checked={!hasSource || !folders.checking} disabled={copying} onChange={() => onChange("dest")} />
      )}
    </>
  );
}
