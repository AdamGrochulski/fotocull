import type { ExportReport } from "../../lib/export";
import { useT } from "../../i18n";

const MAX_FILES = 8;

/** What an export did, or with `dry` would do, with everything left out. */
export function Outcome({ report, dry }: { report: ExportReport; dry?: boolean }) {
  const t = useT().done.send;
  const lines = [
    dry
      ? t.plan(report.added, report.renamed, report.removed, report.kept)
      : t.done(report.added, report.renamed, report.removed),
    report.missing > 0 && t.missing(report.missing),
    report.changed > 0 && t.changed(report.changed),
    report.foreign > 0 && t.foreign(report.foreign),
    report.retouched > 0 && t.retouched(report.retouched),
  ].filter((l) => l !== false);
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
