import { useAppState } from "../../state/appStore";
import { useT } from "../../i18n";
import { Button } from "../../ui/Button";
import { Progress } from "../../ui/Progress";
import { DestLine } from "./DestLine";
import { cardTitle, folderName } from "./names";
import { PEEK } from "./Peek";
import type { CardStepState } from "./useCardStep";

/** The scan in progress, where its result will be. */
export function Scanning({ step }: { step: CardStepState }) {
  const { sourceDir, destDir, folders, scanStage, scanProgress, indexProgress, cancelScan, cancelling } = useAppState();
  const t = useT();
  const { scanned } = step.session;
  const card = scanned ?? step.cards?.find((c) => c.path === sourceDir);
  const title = card && card.path === sourceDir ? cardTitle(t, card) : folderName(sourceDir ?? "");
  return (
    <>
      <div className="card-peek" aria-hidden>
        {Array.from({ length: PEEK }, (_, i) => (
          <span key={i} className="card-peek__slot" />
        ))}
      </div>
      <h1 className="card-title">{title}</h1>
      {scanStage === "index" && indexProgress ? (
        // Files known from an earlier scan are counted done at once; only
        // new ones are read, so the estimate covers what is really left.
        <Progress
          key={indexProgress.jobId}
          label={indexProgress.kind === "video" ? t.card.readingVideos : t.card.readingPhotos}
          done={indexProgress.done}
          total={indexProgress.total}
          bytesDone={indexProgress.bytesDone}
          bytesTotal={indexProgress.bytesTotal}
          onCancel={cancelScan}
          cancelling={cancelling}
        />
      ) : (
        <div className="card-walk">
          <span>{t.card.walking(scanProgress?.filesScanned ?? 0, scanProgress?.imagesFound ?? 0)}</span>
          <Button size="s" onClick={cancelScan} disabled={cancelling}>
            {cancelling ? t.card.stopping : t.common.cancel}
          </Button>
        </div>
      )}
      <DestLine path={folders.dest.path ?? destDir} card={!!card} />
    </>
  );
}
