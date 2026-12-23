import { useEffect, useRef, useState } from "react";
import { openDestFolder } from "../../lib/fs";
import { focusInstead } from "../../lib/keys";
import { shortPath } from "../../lib/paths";
import { useAppState } from "../../state/appStore";
import { useT, type Dict } from "../../i18n";
import { Icon } from "../../components/Icon";
import { Button } from "../../ui/Button";
import { Progress } from "../../ui/Progress";
import { Switch } from "../../ui/Switch";
import { CopyErrors } from "./CopyErrors";
import { problemOf } from "./problems";
import { useDestGone } from "./useDestGone";
import { describe, type CopyView } from "./useCopyView";

/** How many are to copy, the copy itself and how it went. */
export function CopyPart({ view, rawAll, onLookOver }: { view: CopyView; rawAll: boolean; onLookOver: () => void }) {
  const { destDir, finish, tally, rawForAll } = useAppState();
  const all = useT();
  const t = all.done;
  const tc = t.copy;
  const { copying, waiting, failed, errors, anyCopied, raw } = view;
  const gone = useDestGone(destDir, `${copying}`);
  const problem = copying ? null : problemOf([...errors, ...failed.map((f) => f.error)], gone);
  const allFailed = failed.length > 0 && failed.length === waiting;
  const over = !copying && anyCopied && waiting === 0;
  // Also when everything was rejected.
  const finished = !copying && waiting === 0 && (anyCopied || tally?.left === 0);

  // After the last decision from the keyboard: pressing on must not copy.
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => focusInstead(back.current), []);

  const rest = tc.rest(view.rejected, view.renamed);
  return (
    <section className="copy">
      <div aria-live="polite">
        <h2 className="copy__title">{title(view, all)}</h2>
        {!copying && view.stopped && (
          <p className="copy__line">{anyCopied ? tc.stopped(describe(view.copied, all)) : tc.stoppedNone}</p>
        )}
        {!copying && !view.stopped && anyCopied && waiting > 0 && (
          <p className="copy__line">{tc.before(describe(view.copied, all))}</p>
        )}
        {over && <Checked view={view} left={tally?.left ?? 0} />}
      </div>
      <Undecided view={view} left={tally?.left ?? 0} onLookOver={onLookOver} backRef={back} />
      {problem && (
        <p className="copy__problem" role="alert">
          {t.errors[problem]}
        </p>
      )}

      {copying && <Running view={view} />}
      {!copying && waiting > 0 && (
        <>
          <CopyErrors failed={failed} errors={problem ? [] : errors} onRetry={allFailed ? undefined : (h) => void finish(h)} />
          {raw.able > 0 && (
            <div className="copy__raw">
              <Switch checked={rawAll} onChange={rawForAll} title={`${tc.rawAllTitle} (R)`}>
                {tc.rawAll}
              </Switch>
              {raw.on > 0 && !rawAll && <p className="copy__note">{tc.rawSome(raw.on, raw.able)}</p>}
            </div>
          )}
          <div className="copy__run">
            <Button variant="main" size="l" wide keys="Enter" onClick={() => void finish()}>
              {allFailed ? tc.again(waiting) : tc.run(view.what)}
            </Button>
          </div>
        </>
      )}
      {destDir && (
        <div className="copy__note">
          <p className="copy__dest" title={destDir}>
            {tc.to} <b>{shortPath(destDir)}</b>
          </p>
          {rest && <p>{rest}</p>}
        </div>
      )}
      {!copying && (anyCopied || finished) && <After copied={anyCopied} fresh={finished} />}
    </section>
  );
}

function title(view: CopyView, all: Dict): string {
  const t = all.done;
  const { copying, waiting, failed, anyCopied } = view;
  if (copying) return t.copy.copying(describe(view.running, all));
  if (waiting === 0) return anyCopied ? t.copy.copied(describe(view.copied, all)) : t.copy.nothing;
  if (failed.length === waiting) return t.copy.failed(waiting);
  return anyCopied ? t.copy.more(waiting) : t.copy.toCopy(view.what);
}

/** What was done to be sure of the copies. */
function Checked({ view, left }: { view: CopyView; left: number }) {
  const tc = useT().done.copy;
  return (
    <>
      <p className="copy__ok">
        <Icon name="check" /> {tc.checked}
      </p>
      <p className="copy__line">
        {view.files > 0 && tc.checkedHow(view.files)} {view.already > 0 && tc.already(view.already)}{" "}
        {left === 0 && tc.takeOut}
      </p>
    </>
  );
}

/** Photos and clips skipped so far, with the way to the first of them. */
function Undecided({
  view,
  left,
  onLookOver,
  backRef,
}: {
  view: CopyView;
  left: number;
  onLookOver: () => void;
  backRef: React.Ref<HTMLButtonElement>;
}) {
  const { showChoose, setMediaTab, goToVideo } = useAppState();
  const tc = useT().done.copy;
  const { next } = view;
  function finishChoosing() {
    if (!next) return;
    if (next.media === "photos") return showChoose(next.index);
    setMediaTab("videos");
    goToVideo(next.index);
    showChoose();
  }
  const open = left > 0 && next !== null;
  return (
    <p className="copy__line">
      {open ? tc.left(left) : tc.allDecided}{" "}
      <Button variant="link" ref={backRef} onClick={open ? finishChoosing : onLookOver}>
        {tc.review}
      </Button>
    </p>
  );
}

function Running({ view }: { view: CopyView }) {
  const { copyProgress, cancelCopy, cancelling } = useAppState();
  const tc = useT().done.copy;
  return (
    <>
      <Progress
        label={tc.progress}
        done={copyProgress?.done ?? 0}
        total={copyProgress?.total ?? 0}
        bytesDone={copyProgress?.bytesDone}
        bytesTotal={copyProgress?.bytesTotal}
        current={copyProgress?.current}
        onCancel={cancelCopy}
        cancelling={cancelling}
      />
      <p className="copy__note">{view.waiting > 0 ? tc.waiting(view.waiting) : tc.canLeave}</p>
    </>
  );
}

/** Where the copies are, and the next card when nothing is left to do. */
function After({ copied, fresh }: { copied: boolean; fresh: boolean }) {
  const { resetToSetup } = useAppState();
  const tc = useT().done.copy;
  const [error, setError] = useState<string>();
  const open = () =>
    void openDestFolder().then(
      () => setError(undefined),
      (e) => setError(String(e)),
    );
  return (
    <>
      <div className="copy__after">
        {copied && (
          <Button outline onClick={open}>
            {tc.openFolder}
          </Button>
        )}
        {fresh && (
          <Button outline onClick={resetToSetup}>
            {tc.newCard}
          </Button>
        )}
      </div>
      {error && <p className="copy__problem">{error}</p>}
    </>
  );
}
