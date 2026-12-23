import { useEffect, useState } from "react";
import type { Update } from "@tauri-apps/plugin-updater";
import { findUpdate, installUpdate } from "../lib/updates";
import { useAppState } from "../state/appStore";
import { useT } from "../i18n";
import "./UpdateBanner.css";

/** Checked once per app run, so going back to the start screen doesn't re-ask. */
let checked = false;
let found: Update | null = null;

/**
 * Offers a newer version on the start screen only: an update restarts the
 * app, so it's never offered in the middle of reviewing a card.
 */
export function UpdateBanner() {
  const tu = useT().screens.update;
  const { mayRestart } = useAppState();
  const [update, setUpdate] = useState<Update | null>(found);
  const [dismissed, setDismissed] = useState(false);
  const [progress, setProgress] = useState<number | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (checked) return;
    checked = true;
    void findUpdate().then((u) => {
      found = u;
      setUpdate(u);
    });
  }, []);

  if (!update || dismissed) return null;
  const installing = progress !== undefined && !error;

  async function install() {
    if (!update) return;
    setError(null);
    setProgress(null);
    try {
      if (!(await installUpdate(update, setProgress, mayRestart))) setProgress(undefined);
    } catch (err) {
      setError(String(err));
    }
  }

  return (
    <div className="update-banner" role="status">
      <span className="update-banner__text">
        {error ? (
          <>{tu.failed(error)}</>
        ) : installing ? (
          <>
            {tu.installing(update.version)}
            {typeof progress === "number" && ` (${Math.round(progress * 100)}%)`}…
          </>
        ) : (
          <>
            fotocull <strong>{update.version}</strong> {tu.available(update.currentVersion)}
          </>
        )}
      </span>
      {!installing && (
        <span className="update-banner__actions">
          <button className="fc-btn" onClick={() => setDismissed(true)}>
            {tu.later}
          </button>
          <button className="fc-btn fc-btn--primary" onClick={install}>
            {error ? tu.tryAgain : tu.install}
          </button>
        </span>
      )}
    </div>
  );
}
