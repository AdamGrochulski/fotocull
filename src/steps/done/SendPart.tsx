import { useEffect, useRef, useState } from "react";
import { openDestFolder } from "../../lib/fs";
import { useAppState } from "../../state/appStore";
import { openEventDialog } from "../../state/eventDialog";
import { cancelExport } from "../../state/exportJob";
import { useT } from "../../i18n";
import { Button } from "../../ui/Button";
import { Progress } from "../../ui/Progress";
import { Capped } from "./Capped";
import { exportStatus } from "./exportState";
import { hasEvent } from "./kept";
import { Outcome } from "./Outcome";
import { SendOptions } from "./SendOptions";
import type { CopyView } from "./useCopyView";
import { useExport, type ExportView } from "./useExport";
import "./SendPart.css";

/** Category folders of what was copied; one line while there is no event. */
export function SendPart({ view }: { view: CopyView }) {
  const { event, categoryList, labels } = useAppState();
  const t = useT().done.send;
  if (hasEvent(event.info, categoryList, labels)) return <Send view={view} />;
  return (
    <section className="send send--none">
      <p>{t.noEvent}</p>
      <Button outline size="s" onClick={() => openEventDialog()}>
        {t.setUp}
      </Button>
    </section>
  );
}

function Send({ view }: { view: CopyView }) {
  const { categoryList } = useAppState();
  const t = useT().done.send;
  const x = useExport(view.copying);
  const [options, setOptions] = useState(false);
  const { job, dry, blocked } = x;
  const shown = categoryList.filter((c) => x.planLater?.counts[c.id]);
  const status = dry && exportStatus(dry);
  // The step's main action once everything kept is copied.
  const main = view.waiting === 0 && !blocked && job.kind === "idle" && !!status && status !== "upToDate";

  return (
    <section className="send">
      <div>
        <h2 className="send__title">{t.title}</h2>
        <p className="send__note" title={t.hint}>
          {t.summary}
        </p>
      </div>
      {x.planLater && shown.length === 0 && <p className="send__note">{t.none}</p>}
      {shown.length > 0 && (
        <Capped className="send__cats" items={shown}>
          {(c) => (
            <li key={c.id}>
              <span title={c.name}>{c.name}</span>
              <span>{x.planLater!.counts[c.id]}</span>
            </li>
          )}
        </Capped>
      )}
      <div>
        <Button variant="link" onClick={() => openEventDialog("categories")}>
          {t.change}
        </Button>
      </div>

      {job.kind === "running" ? (
        <Progress
          key={job.jobId}
          label={t.progress}
          done={job.progress?.done ?? 0}
          total={job.progress?.total ?? 0}
          bytesDone={job.progress?.bytesDone}
          bytesTotal={job.progress?.bytesTotal}
          current={job.progress?.current}
          cancelling={job.cancelling}
          onCancel={cancelExport}
        />
      ) : (
        <Button
          variant={main ? "main" : "quiet"}
          outline={!main}
          wide
          disabled={!!blocked || x.checking}
          onClick={() => void x.run()}
        >
          {t.run}
        </Button>
      )}
      <Status x={x} quiet={shown.length === 0} />
      <div>
        <button
          type="button"
          className={`send__more ${options ? "is-open" : ""}`}
          aria-expanded={options}
          onClick={() => setOptions(!options)}
        >
          {t.options}
        </button>
      </div>
      {options && <SendOptions x={x} />}
    </section>
  );
}

/** One line under the button: why it can't be pressed, how the export went,
 * or how the folders compare with what is kept. `quiet`: a line above says no
 * photo has a category. */
function Status({ x, quiet }: { x: ExportView; quiet: boolean }) {
  const t = useT().done.send;
  const { job, dry, blocked, error, waiting } = x;
  // An export that ends while this is open shows how it went.
  const box = useRef<HTMLDivElement>(null);
  const before = useRef(job.kind);
  useEffect(() => {
    if (before.current === "running" && job.kind !== "running") box.current?.scrollIntoView({ block: "nearest" });
    before.current = job.kind;
  }, [job.kind]);
  if (job.kind === "running") return null;
  const status = dry && exportStatus(dry);
  return (
    <div className="send__status" aria-live="polite" ref={box}>
      {error && <p className="send__problem">{error}</p>}
      {blocked && !(error && blocked === "reading") && !(quiet && blocked === "noCopied") && <p>{t[blocked]}</p>}
      {job.kind === "done" ? (
        <>
          <Outcome report={job.report} sent={job} />
          <OpenExport />
        </>
      ) : (
        !blocked && status && status !== "never" && (
          <>
            <p>{status === "upToDate" ? t.upToDate : t.changedSince}</p>
            <OpenExport />
          </>
        )
      )}
      {!blocked && waiting > 0 && <p>{t.waiting(waiting)}</p>}
    </div>
  );
}

function OpenExport() {
  const t = useT().done.send;
  const [error, setError] = useState<string>();
  return (
    <>
      <Button variant="link" onClick={() => void openDestFolder("export").catch((e) => setError(String(e)))}>
        {t.open}
      </Button>
      {error && <p className="send__problem">{error}</p>}
    </>
  );
}
