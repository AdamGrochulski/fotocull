import { useEffect, useRef, useState } from "react";
import { etaLabel, etaSeconds } from "../lib/jobs";
import { useT } from "../i18n";
import "./JobProgress.css";

interface JobProgressProps {
  /** What is running, e.g. "Copying". */
  label: string;
  done: number;
  total: number;
  /** Bytes, when known: they drive the bar and the time estimate. */
  bytesDone?: number;
  bytesTotal?: number;
  /** Item in progress (a file name). */
  current?: string;
  onCancel?: () => void;
  /** Once clicked the job is stopping; the button says so. */
  cancelling?: boolean;
  /** One line instead of a block (grid header). */
  compact?: boolean;
}

/**
 * Progress of a long backend job: a bar, "done / total", a time estimate and
 * a Cancel button. Remount it (React `key`) for a new job so the estimate
 * starts fresh.
 */
export function JobProgress({
  label,
  done,
  total,
  bytesDone,
  bytesTotal,
  current,
  onCancel,
  cancelling,
  compact,
}: JobProgressProps) {
  const t = useT();
  const startedAt = useRef(Date.now());
  // Re-render every second so the estimate moves between progress events.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const byBytes = !!bytesTotal && bytesTotal > 0;
  const part = byBytes ? (bytesDone ?? 0) / bytesTotal! : total > 0 ? done / total : 0;
  const pct = Math.min(100, Math.round(part * 100));
  const eta = byBytes
    ? etaSeconds(startedAt.current, now, bytesDone ?? 0, bytesTotal!)
    : etaSeconds(startedAt.current, now, done, total);

  return (
    <div className={`job ${compact ? "job--compact" : ""}`} role="status" aria-live="polite">
      <div className="job-line">
        <span className="job-label">
          {label} {done} / {total}
        </span>
        <span className="job-pct">{pct}%</span>
        {!compact && <span className="job-eta">{etaLabel(eta, t.grid.job.eta)}</span>}
        {onCancel && (
          <button className="fc-btn job-cancel" onClick={onCancel} disabled={cancelling}>
            {cancelling ? t.grid.job.stopping : t.common.cancel}
          </button>
        )}
      </div>
      <div className="job-bar" aria-hidden>
        <i style={{ width: `${pct}%` }} />
      </div>
      {!compact && current && <div className="job-current">{current}</div>}
    </div>
  );
}
