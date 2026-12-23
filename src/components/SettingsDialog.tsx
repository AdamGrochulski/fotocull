import { useEffect, useState, type ReactNode } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useAppState } from "../state/appStore";
import { useSettings } from "../state/settings";
import { cacheSize, clearCache } from "../lib/cache";
import { forgetPreviews } from "../lib/previews";
import { editorProgram, pickEditor, resetEditor } from "../lib/editor";
import { DECIDE_KEYS } from "../lib/keyStyle";
import {
  BURST_GAP_MAX,
  BURST_GAP_MIN,
  GROUP_FACES_MAX,
  GROUP_FACES_MIN,
  formatBytes,
  type KeyStyle,
  type Language,
} from "../lib/settingsStore";
import { useT } from "../i18n";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Field } from "../ui/Field";
import { Key } from "../ui/Key";
import { Segmented } from "../ui/Segmented";
import { Switch } from "../ui/Switch";
import { version } from "../../package.json";
import { Icon } from "./Icon";
import "./SettingsDialog.css";

const GITHUB = "https://github.com/AdamGrochulski";

/** The gear that opens the settings, on the screens from before 2.0. */
export function SettingsButton() {
  const { openSettings } = useSettings();
  const t = useT();
  return (
    <button className="fc-btn settings-gear" onClick={openSettings} title={`${t.common.settings} (Ctrl+,)`} aria-label={t.common.settings}>
      <Icon name="settings" />
    </button>
  );
}

/** The settings, saved as they change. */
export function SettingsDialog() {
  const { dialogOpen, closeSettings } = useSettings();
  return dialogOpen ? <Settings onClose={closeSettings} /> : null;
}

function Settings({ onClose }: { onClose: () => void }) {
  const { settings, update } = useSettings();
  const t = useT();
  const ts = t.screens.settings;
  const languages: { value: Language; label: string }[] = [
    { value: "auto", label: ts.languageAuto },
    { value: "en", label: ts.languageEn },
    { value: "pl", label: ts.languagePl },
  ];
  const keyStyles: { value: KeyStyle; label: string }[] = [
    { value: "upDown", label: ts.keysUpDown },
    { value: "classic", label: ts.keysClassic },
  ];
  const keys = DECIDE_KEYS[settings.keyStyle];

  return (
    <Dialog title={t.common.settings} onClose={onClose}>
      <Group title={ts.language}>
        <Segmented
          label={ts.language}
          options={languages}
          value={settings.language}
          onChange={(language) => update({ language })}
        />
      </Group>

      <Group title={ts.keys}>
        <Segmented
          label={ts.keys}
          options={keyStyles}
          value={settings.keyStyle}
          onChange={(keyStyle) => update({ keyStyle })}
        />
        <p className="settings-keys">
          <Key k={keys.keep[0]} /> {ts.keep}
          <Key k={keys.reject[0]} /> {ts.reject}
          <Key k={keys.next[0]} />
          <Key k={keys.previous[0]} /> {ts.move}
        </p>
      </Group>

      <Group title={ts.copying}>
        <Switch checked={settings.defaultArw} onChange={(defaultArw) => update({ defaultArw })}>
          {ts.defaultArw}
        </Switch>
      </Group>

      <Group title={ts.bursts}>
        <NumberField
          label={ts.burstBefore}
          suffix={ts.burstAfter}
          min={BURST_GAP_MIN}
          max={BURST_GAP_MAX}
          step={0.5}
          value={settings.burstGapSec}
          onValue={(burstGapSec) => update({ burstGapSec })}
        />
        <Switch checked={settings.carryInBurst} onChange={(carryInBurst) => update({ carryInBurst })}>
          {ts.carryInBurst}
        </Switch>
      </Group>

      <Group title={ts.faces} hint={ts.facesHint}>
        <Switch checked={settings.detectFaces} onChange={(detectFaces) => update({ detectFaces })}>
          {ts.detectFaces}
        </Switch>
        <NumberField
          label={ts.groupFrom}
          suffix={ts.groupAfter}
          min={GROUP_FACES_MIN}
          max={GROUP_FACES_MAX}
          step={1}
          disabled={!settings.detectFaces}
          value={settings.groupFaces}
          onValue={(v) => update({ groupFaces: Math.round(v) })}
        />
      </Group>

      <EditorGroup />
      <CacheGroup />

      <Group title={ts.about}>
        <p className="settings-about">
          <a href={`${GITHUB}/fotocull/releases/tag/v${version}`} title={t.screens.start.release} onClick={openLink}>
            fotocull {version}
          </a>
          <a href={GITHUB} title={t.screens.start.author} onClick={openLink}>
            GitHub <Icon name="external" />
          </a>
        </p>
      </Group>
    </Dialog>
  );
}

/** In the system browser: the app's own window never leaves the app. */
function openLink(e: React.MouseEvent<HTMLAnchorElement>) {
  e.preventDefault();
  openUrl(e.currentTarget.href).catch((err) => console.warn("Link not opened:", err));
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="settings-group">
      <h3>{title}</h3>
      {children}
      {hint && <p className="settings-hint">{hint}</p>}
    </section>
  );
}

/** A number in range. What is typed stays until the field is left, so "12" can
 * begin with a 1 that is out of range. */
function NumberField({
  value,
  min,
  max,
  onValue,
  ...rest
}: {
  label: string;
  suffix: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled?: boolean;
  onValue: (v: number) => void;
}) {
  const [typed, setTyped] = useState<string>();
  return (
    <Field
      row
      type="number"
      min={min}
      max={max}
      value={typed ?? value}
      onChange={(e) => {
        setTyped(e.currentTarget.value);
        const v = e.currentTarget.valueAsNumber;
        if (v >= min && v <= max) onValue(v);
      }}
      onBlur={() => setTyped(undefined)}
      {...rest}
    />
  );
}

/** Which program opens copied photos. */
function EditorGroup() {
  const ts = useT().screens.settings;
  // null: the system's default; undefined: not read yet.
  const [editor, setEditor] = useState<string | null>();
  const [error, setError] = useState<string>();
  const failed = (e: unknown) => setError(String(e));
  useEffect(() => {
    editorProgram().then(setEditor, failed);
  }, []);
  return (
    <Group title={ts.editor} hint={error ?? ts.editorHint}>
      <div className="settings-row">
        <span className="settings-row__text" title={editor ?? undefined}>
          {editor ? ts.editorProgram(editor.split(/[\\/]/).pop() ?? editor) : ts.editorDefault}
        </span>
        {editor && (
          <Button size="s" onClick={() => void resetEditor().then(() => setEditor(null), failed)}>
            {ts.editorReset}
          </Button>
        )}
        <Button size="s" outline onClick={() => void pickEditor().then((p) => p && setEditor(p), failed)}>
          {ts.editorPick}
        </Button>
      </div>
    </Group>
  );
}

/** The previews on disk. */
function CacheGroup() {
  const { phase } = useAppState();
  const ts = useT().screens.settings;
  const [size, setSize] = useState<number | null>(null);
  const [clearing, setClearing] = useState(false);
  // Later it would pull previews out from under the photos shown.
  const canClear = phase === "setup";
  useEffect(() => {
    cacheSize().then(setSize, () => setSize(null));
  }, []);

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
    <Group title={ts.cache} hint={canClear ? ts.clearHint : ts.clearUnavailable}>
      <div className="settings-row">
        <span className="settings-row__text">{ts.onDisk(size === null ? "…" : formatBytes(size))}</span>
        <Button size="s" outline onClick={() => void clear()} disabled={!canClear || clearing || size === 0}>
          {clearing ? ts.clearing : ts.clear}
        </Button>
      </div>
    </Group>
  );
}
