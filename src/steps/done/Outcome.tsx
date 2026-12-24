import type { ExportReport } from "../../lib/export";
import { useT } from "../../i18n";

const MAX_FILES = 8;

/**
 * What an export did, with everything left out: `photos` in `sizes`, and the
 * files that took when they aren't simply all new. Without `sent` it is what an
 * export would do.
 */
export function Outcome({ report, sent }: { report: ExportReport; sent?: { photos: number; sizes: number } }) {
  const t = useT().done.send;
  const { added, renamed, removed, kept } = report;
  const whole = !report.cancelled && report.errors.length === 0;
  const out = sent ? sent.photos - report.missing : 0;
  const lines = [
    !sent && t.plan(added, renamed, removed, kept),
    sent && whole && t.done(out, sent.sizes),
    sent && (!whole || renamed + removed + kept > 0) && t.doneFiles(added, renamed, removed, kept),
    report.missing > 0 && t.missing(report.missing),
    report.changed > 0 && t.changed(report.changed),
    report.foreign > 0 && t.foreign(report.foreign),
    report.retouched > 0 && t.retouched(report.retouched),
  ].filter((l) => typeof l === "string");
  return (
    <div className="send-outcome">
      {lines.map((l) => (
        <p key={l}>{l}</p>
      ))}
      {report.cancelled && <p>{t.cancelled}</p>}
      <Files title={t.unmatched(report.unmatched.length)} files={report.unmatched} />
      <Files title={t.older(report.older.length)} files={report.older} />
      <Files title={t.errors(report.errors.length)} files={report.errors} problem />
    </div>
  );
}

/** Up to eight files under a line saying what they are. */
function Files({ title, files, problem }: { title: string; files: readonly string[]; problem?: boolean }) {
  if (files.length === 0) return null;
  return (
    <div className={problem ? "send__problem" : undefined}>
      <p>{title}</p>
      <ul>
        {files.slice(0, MAX_FILES).map((f, i) => (
          <li key={i}>{f}</li>
        ))}
        {files.length > MAX_FILES && <li>...</li>}
      </ul>
    </div>
  );
}
