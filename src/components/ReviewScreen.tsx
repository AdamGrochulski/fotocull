import { useEffect, useRef } from "react";
import { useAppState } from "../state/appStore";
import { focusInstead, type Binding } from "../lib/keys";
import { useKeymap } from "../shell/keymap";
import { Progress } from "../ui/Progress";
import { useT } from "../i18n";
import { Icon } from "./Icon";
import "./ReviewScreen.css";

// For the grid.
export { RenameField } from "../steps/choose/RenameField";

export function ReviewComplete() {
  const {
    photos,
    videos,
    destDir,
    decisions,
    videoDecisions,
    showChoose,
    copyStage,
    copyProgress,
    pendingCopies,
    finish,
    cancelCopy,
    cancelling,
    showGrid,
    reviewTotal,
    photoNumber,
    undo,
    tally,
  } = useAppState();
  const t = useT();
  const lbl = t.review.keys;
  const tx = t.review.done;
  const left = tally?.left ?? 0;
  const idle = copyStage !== "copying";
  const lookOver = () => {
    showChoose();
    showGrid();
  };
  const keymap: Binding[] = [
    {
      keys: ["Enter"],
      run: () => (idle ? void finish() : false),
      hint: idle ? { label: pendingCopies === 0 ? lbl.finish : lbl.copy } : undefined,
    },
    { keys: ["U", "Backspace", "Mod+Z"], run: () => void undo("photos"), hint: { label: lbl.undo } },
    { keys: ["["], run: () => showChoose(), hint: { label: lbl.back } },
    { keys: ["G"], run: () => (photos.length ? lookOver() : false), hint: { label: lbl.grid } },
  ];
  useKeymap(keymap, t.shell.keymaps.done);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => focusInstead(back.current), []);

  const inReview = decisions.filter((_, i) => photoNumber(i) > 0);
  const accepted = inReview.filter((d) => d?.kind === "accept").length;
  const rejected = inReview.filter((d) => d?.kind === "reject").length;
  const withArw = inReview.filter((d) => d?.kind === "accept" && d.includeArw).length;
  const renamed = inReview.filter((d) => d?.kind === "accept" && d.newName).length;
  const videosAccepted = videoDecisions.filter((d) => d?.kind === "accept").length;
  const hasVideos = videos.length > 0;

  return (
    <div className="review review--done">
      <h2>{left > 0 ? t.done.step : tx.title}</h2>
      <p className="review-done-sub">{left > 0 ? t.choose.left(left) : tx.reviewed(reviewTotal)}</p>

      <div className="scan-stats">
        <Stat label={tx.accepted} value={accepted} />
        <Stat label={tx.rejected} value={rejected} />
        <Stat label={tx.withArw} value={withArw} />
        <Stat label={tx.renamed} value={renamed} />
      </div>

      {copyStage !== "copying" && (
        <>
          <p className="review-note">
            {tx.noteBefore} <code>{destDir}</code> {tx.noteAfter}
          </p>
          <div className="review-done-actions">
            <button ref={back} className="fc-btn" onClick={() => showChoose()}>
              ← {tx.backToLast}
            </button>
            <button className="fc-btn" onClick={lookOver} disabled={photos.length === 0}>
              <Icon name="grid" /> {tx.lookOver}
            </button>
            <button
              className="fc-btn fc-btn--primary"
              onClick={() => void finish()}
              title={pendingCopies === 0 ? tx.finishTitle : tx.copyTitle}
            >
              {pendingCopies === 0 ? tx.finish : tx.copyN(pendingCopies)} →
            </button>
          </div>
          {hasVideos && videosAccepted > 0 && (
            <p className="review-note">{tx.videos(videosAccepted)}</p>
          )}
        </>
      )}

      {copyStage === "copying" && (
        <Progress
          label={tx.copyingJob}
          done={copyProgress?.done ?? 0}
          total={copyProgress?.total ?? pendingCopies}
          bytesDone={copyProgress?.bytesDone}
          bytesTotal={copyProgress?.bytesTotal}
          current={copyProgress?.current}
          onCancel={cancelCopy}
          cancelling={cancelling}
        />
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="scan-stat">
      <div className="scan-stat__value">{value}</div>
      <div className="scan-stat__label">{label}</div>
    </div>
  );
}
