import { useEffect, useRef, useState } from "react";
import { useAppState } from "../state/appStore";
import { useSettings } from "../state/settings";
import { cacheSize, clearCache } from "../lib/cache";
import { forgetPreviews } from "../lib/previews";
import { editorProgram, pickEditor, resetEditor } from "../lib/editor";
import {
  BURST_GAP_MAX,
  BURST_GAP_MIN,
  GROUP_FACES_MAX,
  GROUP_FACES_MIN,
  formatBytes,
  type Language,
} from "../lib/settingsStore";
import { useT } from "../i18n";
import { Icon } from "./Icon";
import "./SettingsDialog.css";

/** The gear that opens the settings (also Ctrl+, / Cmd+,). */
export function SettingsButton() {
  const { openSettings } = useSettings();
  const t = useT();
  return (
    <button
      className="fc-btn settings-gear"
      onClick={openSettings}
      title={`${t.common.settings} (Ctrl+,)`}
      aria-label={t.common.settings}
    >
      <Icon name="settings" />
    </button>
  );
}

export function SettingsDialog() {
  const { settings, update, dialogOpen, openSettings, closeSettings } = useSettings();
  const { phase } = useAppState();
  const t = useT();
  const ts = t.screens.settings;
  const languages: [Language, string][] = [
    ["auto", ts.languageAuto],
    ["en", ts.languageEn],
    ["pl", ts.languagePl],
  ];
  const ref = useRef<HTMLDialogElement>(null);
  const [size, setSize] = useState<number | null>(null);
  const [clearing, setClearing] = useState(false);
  // The editor program (null: the system's default; undefined: not read yet).
  const [editor, setEditor] = useState<string | null>();
  const [editorError, setEditorError] = useState<string>();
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
      setEditorError(undefined);
      editorProgram().then(setEditor, (e) => setEditorError(String(e)));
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
      forgetPreviews();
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
        <h2>{t.common.settings}</h2>

        <fieldset className="settings__group">
          <legend>{ts.language}</legend>
          {languages.map(([value, label]) => (
            <label className="settings__choice" key={value}>
              <input
                type="radio"
                name="language"
                checked={settings.language === value}
                onChange={() => update({ language: value })}
              />
              <span lang={value === "auto" ? undefined : value}>{label}</span>
            </label>
          ))}
        </fieldset>

        <fieldset className="settings__group">
          <legend>{ts.arrows}</legend>
          <label className="settings__choice">
            <input
              type="radio"
              name="arrows"
              checked={settings.arrowKeys === "decide"}
              onChange={() => update({ arrowKeys: "decide" })}
            />
            <span>
              {ts.decide}: <kbd>→</kbd> {ts.keep}, <kbd>←</kbd> {ts.reject}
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
              {ts.move}: <kbd>→</kbd> {ts.next}, <kbd>←</kbd> {ts.previous} ({ts.decideWith}{" "}
              <kbd>A</kbd> / <kbd>X</kbd>)
            </span>
          </label>
        </fieldset>

        <fieldset className="settings__group">
          <legend>{ts.copying}</legend>
          <label className="settings__choice">
            <input
              type="checkbox"
              checked={settings.defaultArw}
              onChange={(e) => update({ defaultArw: e.currentTarget.checked })}
            />
            <span>{ts.defaultArw}</span>
          </label>
        </fieldset>

        <fieldset className="settings__group">
          <legend>{ts.bursts}</legend>
          <label className="settings__choice">
            <span>{ts.burstBefore}</span>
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
            <span>{ts.burstAfter}</span>
          </label>
          <label className="settings__choice">
            <input
              type="checkbox"
              checked={settings.carryInBurst}
              onChange={(e) => update({ carryInBurst: e.currentTarget.checked })}
            />
            <span>{ts.carryInBurst}</span>
          </label>
        </fieldset>

        <fieldset className="settings__group">
          <legend>{ts.faces}</legend>
          <label className="settings__choice">
            <input
              type="checkbox"
              checked={settings.detectFaces}
              onChange={(e) => update({ detectFaces: e.currentTarget.checked })}
            />
            <span>{ts.detectFaces}</span>
          </label>
          <label className="settings__choice">
            <span>{ts.groupFrom}</span>
            <input
              type="number"
              className="settings__number"
              min={GROUP_FACES_MIN}
              max={GROUP_FACES_MAX}
              step={1}
              disabled={!settings.detectFaces}
              value={settings.groupFaces}
              onChange={(e) => {
                const v = e.currentTarget.valueAsNumber;
                if (Number.isFinite(v)) {
                  update({ groupFaces: Math.min(GROUP_FACES_MAX, Math.max(GROUP_FACES_MIN, Math.round(v))) });
                }
              }}
            />
            <span>{ts.groupAfter}</span>
          </label>
          <p className="settings__hint">{ts.facesHint}</p>
        </fieldset>

        <fieldset className="settings__group">
          <legend>{ts.cache}</legend>
          <div className="settings__choice">
            <span>{ts.onDisk(size === null ? "…" : formatBytes(size))}</span>
            <button
              type="button"
              className="fc-btn"
              onClick={() => void clear()}
              disabled={!canClear || clearing || size === 0}
              title={canClear ? ts.clearHint : ts.clearUnavailable}
            >
              {clearing ? ts.clearing : ts.clear}
            </button>
          </div>
        </fieldset>

        <fieldset className="settings__group">
          <legend>{ts.editor}</legend>
          <div className="settings__choice settings__editor">
            <span className="settings__path" title={editor ?? undefined}>
              {editor ? ts.editorProgram(editor.split(/[\\/]/).pop() ?? editor) : ts.editorDefault}
            </span>
            <button
              type="button"
              className="fc-btn"
              onClick={() =>
                void pickEditor().then(
                  (p) => p && setEditor(p),
                  (e) => setEditorError(String(e)),
                )
              }
            >
              {ts.editorPick}
            </button>
            {editor && (
              <button
                type="button"
                className="fc-btn"
                onClick={() =>
                  void resetEditor().then(
                    () => setEditor(null),
                    (e) => setEditorError(String(e)),
                  )
                }
              >
                {ts.editorReset}
              </button>
            )}
          </div>
          <p className="settings__hint">{editorError ?? ts.editorHint}</p>
        </fieldset>

        <div className="settings__actions">
          <button className="fc-btn fc-btn--primary" value="done">
            {t.common.done}
          </button>
        </div>
      </form>
    </dialog>
  );
}
