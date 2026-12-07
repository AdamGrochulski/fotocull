import { useEffect, useRef, useState } from "react";
import { useAppState } from "../state/appStore";
import { useSettings } from "../state/settings";
import { cacheSize, clearCache } from "../lib/cache";
import { BURST_GAP_MAX, BURST_GAP_MIN, formatBytes } from "../lib/settingsStore";
import "./SettingsDialog.css";

/** The gear that opens the settings (also Ctrl+, / Cmd+,). */
export function SettingsButton() {
  const { openSettings } = useSettings();
  return (
    <button className="fc-btn settings-gear" onClick={openSettings} title="Settings (Ctrl+,)" aria-label="Settings">
      ⚙
    </button>
  );
}

export function SettingsDialog() {
  const { settings, update, dialogOpen, openSettings, closeSettings } = useSettings();
  const { phase } = useAppState();
  const ref = useRef<HTMLDialogElement>(null);
  const [size, setSize] = useState<number | null>(null);
  const [clearing, setClearing] = useState(false);
  // Clearing would pull previews out from under the review or the scan report.
  const canClear = phase === "setup" || phase === "summary";

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (dialogOpen && !d.open) d.showModal();
    if (!dialogOpen && d.open) d.close();
    if (dialogOpen) {
      setSize(null);
      cacheSize().then(setSize, () => setSize(null));
    }
  }, [dialogOpen]);

  // Ctrl+, (Cmd+, on macOS) anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === ",") {
        e.preventDefault();
        openSettings();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openSettings]);

  async function clear() {
    setClearing(true);
    try {
      await clearCache();
      setSize(await cacheSize());
    } catch (err) {
      console.error("Failed to clear the cache:", err);
    } finally {
      setClearing(false);
    }
  }

  return (
    <dialog ref={ref} className="settings" onClose={closeSettings}>
      <form method="dialog" className="settings__body">
        <h2>Settings</h2>

        <fieldset className="settings__group">
          <legend>Arrow keys in single view</legend>
          <label className="settings__choice">
            <input
              type="radio"
              name="arrows"
              checked={settings.arrowKeys === "decide"}
              onChange={() => update({ arrowKeys: "decide" })}
            />
            <span>
              Decide: <kbd>→</kbd> keep, <kbd>←</kbd> reject
            </span>
          </label>
          <label className="settings__choice">
            <input
              type="radio"
              name="arrows"
              checked={settings.arrowKeys === "navigate"}
              onChange={() => update({ arrowKeys: "navigate" })}
            />
            <span>
              Move: <kbd>→</kbd> next, <kbd>←</kbd> previous (decide with <kbd>A</kbd> / <kbd>X</kbd>)
            </span>
          </label>
        </fieldset>

        <fieldset className="settings__group">
          <legend>Copying</legend>
          <label className="settings__choice">
            <input
              type="checkbox"
              checked={settings.defaultArw}
              onChange={(e) => update({ defaultArw: e.currentTarget.checked })}
            />
            <span>Copy the ARW with every kept photo (you can still turn it off per photo)</span>
          </label>
        </fieldset>

        <fieldset className="settings__group">
          <legend>Bursts</legend>
          <label className="settings__choice">
            <span>Frames shot at most</span>
            <input
              type="number"
              className="settings__number"
              min={BURST_GAP_MIN}
              max={BURST_GAP_MAX}
              step={0.5}
              value={settings.burstGapSec}
              onChange={(e) => {
                const v = e.currentTarget.valueAsNumber;
                if (Number.isFinite(v)) {
                  update({ burstGapSec: Math.min(BURST_GAP_MAX, Math.max(BURST_GAP_MIN, v)) });
                }
              }}
            />
            <span>s apart are one burst</span>
          </label>
          <label className="settings__choice">
            <input
              type="checkbox"
              checked={settings.carryInBurst}
              onChange={(e) => update({ carryInBurst: e.currentTarget.checked })}
            />
            <span>Carry the name and ARW choice to the next frame of a burst</span>
          </label>
        </fieldset>

        <fieldset className="settings__group">
          <legend>Preview cache</legend>
          <div className="settings__choice">
            <span>{size === null ? "…" : formatBytes(size)} on disk</span>
            <button
              type="button"
              className="fc-btn"
              onClick={() => void clear()}
              disabled={!canClear || clearing || size === 0}
              title={canClear ? "Previews are made again when needed" : "Available on the start and summary screens"}
            >
              {clearing ? "Clearing…" : "Clear"}
            </button>
          </div>
        </fieldset>

        <div className="settings__actions">
          <button className="fc-btn fc-btn--primary" value="done">
            Done
          </button>
        </div>
      </form>
    </dialog>
  );
}
