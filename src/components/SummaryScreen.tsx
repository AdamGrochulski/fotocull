import { useAppState } from "../state/appStore";
import { openDestFolder } from "../lib/fs";
import { SettingsButton } from "./SettingsDialog";
import { useT } from "../i18n";
import { Icon } from "./Icon";
import "./SummaryScreen.css";

export function SummaryScreen() {
  const {
    destDir,
    decisions,
    videoDecisions,
    copyReport,
    videoReport,
    copyCancelled,
    resetToSetup,
    startScan,
  } = useAppState();
  const ts = useT().screens.summary;

  const accepted = decisions.filter((d) => d?.kind === "accept").length;
  const rejected = decisions.filter((d) => d?.kind === "reject").length;
  const withArw = decisions.filter((d) => d?.kind === "accept" && d.includeArw).length;
  const renamed = decisions.filter((d) => d?.kind === "accept" && d.newName).length;

  const videosAccepted = videoDecisions.filter((d) => d?.kind === "accept").length;
  const hadVideos = videoDecisions.some((d) => d !== undefined);

  const totalFiles = (copyReport?.filesCopied ?? 0) + (videoReport?.filesCopied ?? 0);
  const errors = [...(copyReport?.errors ?? []), ...(videoReport?.errors ?? [])];

  return (
    <div className="summary">
      <header className="summary-head">
        <div className="summary-mark" aria-hidden>
          <Icon name="check" />
        </div>
        <h1>{ts.title}</h1>
        <p className="summary-sub">
          {ts.copied(copyReport?.copied ?? 0, videoReport?.copied ?? 0, totalFiles)}
        </p>
      </header>

      <div className="scan-stats summary-stats">
        <Stat label={ts.accepted} value={accepted} />
        <Stat label={ts.rejected} value={rejected} />
        <Stat label={ts.withArw} value={withArw} />
        <Stat label={ts.renamed} value={renamed} />
        {hadVideos && <Stat label={ts.videosKept} value={videosAccepted} />}
      </div>

      <div className="summary-dest">
        <span className="fc-label">{ts.savedTo}</span>
        <code className="summary-path">{destDir}</code>
        <button
          className="fc-btn"
          onClick={() => void openDestFolder().catch((err) => console.error(err))}
          disabled={!destDir}
        >
          {ts.openFolder}
        </button>
      </div>

      {copyCancelled && (
        <p className="summary-note">{ts.stopped}</p>
      )}

      {errors.length > 0 && (
        <div className="summary-errors">
          <strong>{ts.errors(errors.length)}</strong>
          <ul>
            {errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="summary-actions">
        <button className="fc-btn" onClick={startScan}>
          {ts.scanAgain}
        </button>
        <button className="fc-btn fc-btn--primary" onClick={resetToSetup}>
          {ts.newSession}
        </button>
        <SettingsButton />
      </div>

      <p className="summary-note">{ts.scanAgainNote}</p>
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
