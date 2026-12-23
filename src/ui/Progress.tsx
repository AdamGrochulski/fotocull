import { useEffect, useRef, useState } from "react";
import { etaLabel, etaSeconds } from "../lib/jobs";
import { useT } from "../i18n";
import { Button } from "./Button";
import "./Progress.css";

export interface ProgressProps {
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
  /** Words only, with a thin bar under them (the top bar). */
  compact?: boolean;
}

/**
 * Progress of a long backend job: a bar, "done / total", a time estimate and
 * a Cancel button. Remount it (React `key`) for a new job so the estimate
 * starts fresh.
 */
export function Progress({
  label,
  done,
  total,
  bytesDone,
  bytesTotal,
  current,
  onCancel,
  cancelling,
  compact,
}: ProgressProps) {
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
    <div className={`ui-progress ${compact ? "ui-progress--compact" : ""}`}>
      <div className="ui-progress__line">
        <span className="ui-progress__label">
          {/* Nothing to count before the job says how much there is. */}
          {label} {total > 0 && `${done} / ${total}`}
        </span>
        {!compact && <span className="ui-progress__eta">{etaLabel(eta, t.grid.job.eta)}</span>}
        {onCancel && (
          <Button size="s" onClick={onCancel} disabled={cancelling}>
            {cancelling ? t.grid.job.stopping : t.common.cancel}
          </Button>
        )}
      </div>
      <div
        className="ui-progress__bar"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <i style={{ width: `${pct}%` }} />
      </div>
      {!compact && current && <div className="ui-progress__current">{current}</div>}
    </div>
  );
}
