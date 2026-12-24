import { useEffect, useId, useState, type ReactNode } from "react";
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
import { Logo } from "../shell/Logo";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Key } from "../ui/Key";
import { Segmented } from "../ui/Segmented";
import { SideTabs } from "../ui/SideTabs";
import { Switch } from "../ui/Switch";
import { version } from "../../package.json";
import { Icon } from "./Icon";
import "./SettingsDialog.css";

const GITHUB = "https://github.com/AdamGrochulski";

const SECTIONS = { general: General, choosing: Choosing, editor: EditorAndStorage, about: About };
type Section = keyof typeof SECTIONS;
/** The one open last, until the app is closed. */
let last: Section = "general";

/** The settings, saved as they change. */
export function SettingsDialog() {
  const { dialogOpen, closeSettings } = useSettings();
  return dialogOpen ? <Settings onClose={closeSettings} /> : null;
}

function Settings({ onClose }: { onClose: () => void }) {
  const t = useT();
  const names = t.screens.settings.sections;
  const [section, setSection] = useState(last);
  const Body = SECTIONS[section];
  return (
    <Dialog title={t.common.settings} size="l" onClose={onClose}>
      <div className="settings">
        <SideTabs
          label={t.common.settings}
          tabs={(Object.keys(SECTIONS) as Section[]).map((value) => ({ value, label: names[value] }))}
          value={section}
          onChange={(s) => setSection((last = s))}
        >
          <Body />
        </SideTabs>
      </div>
    </Dialog>
  );
}

function General() {
  const { settings, update } = useSettings();
  const ts = useT().screens.settings;
  const languages: { value: Language; label: string }[] = [
    { value: "auto", label: ts.languageAuto },
    { value: "en", label: ts.languageEn },
    { value: "pl", label: ts.languagePl },
  ];
  return (
    <>
      <Row label={ts.language}>
        <Segmented
          label={ts.language}
          options={languages}
          value={settings.language}
          onChange={(language) => update({ language })}
        />
      </Row>
      <div className="settings-keys" role="group" aria-label={ts.keys}>
        <p>{ts.keys}</p>
        <KeyChoice value="upDown" name={ts.keysUpDown} />
        <KeyChoice value="classic" name={ts.keysClassic} />
      </div>
    </>
  );
}

/** One of the two key styles, drawn with its keys. */
function KeyChoice({ value, name }: { value: KeyStyle; name: string }) {
  const { settings, update } = useSettings();
  const ts = useT().screens.settings;
  const keys = DECIDE_KEYS[value];
  return (
    <button type="button" aria-label={name} aria-pressed={settings.keyStyle === value} onClick={() => update({ keyStyle: value })}>
      <b>{name}</b>
      <span>
        <Key k={keys.keep[0]} /> {ts.keep}
      </span>
      <span>
        <Key k={keys.reject[0]} /> {ts.reject}
      </span>
      <span>
        <Key k={keys.previous[0]} />
        <Key k={keys.next[0]} /> {ts.move}
      </span>
    </button>
  );
}

function Choosing() {
  const { settings, update } = useSettings();
  const ts = useT().screens.settings;
  return (
    <>
      <Switch row checked={settings.defaultArw} title={ts.defaultArwTitle} onChange={(defaultArw) => update({ defaultArw })}>
        {ts.defaultArw}
      </Switch>
      <NumberRow
        label={ts.burstGap}
        title={ts.burstGapTitle}
        unit={ts.seconds}
        min={BURST_GAP_MIN}
        max={BURST_GAP_MAX}
        step={0.5}
        value={settings.burstGapSec}
        onValue={(burstGapSec) => update({ burstGapSec })}
      />
      <Switch
        row
        checked={settings.carryInBurst}
        title={ts.carryInBurstTitle}
        onChange={(carryInBurst) => update({ carryInBurst })}
      >
        {ts.carryInBurst}
      </Switch>
      <Switch row checked={settings.detectFaces} title={ts.detectFacesTitle} onChange={(detectFaces) => update({ detectFaces })}>
        {ts.detectFaces}
      </Switch>
      <NumberRow
        under
        label={ts.groupFrom}
        title={ts.groupFromTitle}
        unit={ts.people}
        min={GROUP_FACES_MIN}
        max={GROUP_FACES_MAX}
        step={1}
        disabled={!settings.detectFaces}
        value={settings.groupFaces}
        onValue={(v) => update({ groupFaces: Math.round(v) })}
      />
    </>
  );
}

function EditorAndStorage() {
  return (
    <>
      <EditorRow />
      <CacheRow />
    </>
  );
}

function About() {
  const ts = useT().screens.settings;
  return (
    <div className="settings-about">
      <Logo size="about" />
      <p>{ts.version(version)}</p>
      <p>
        <a href={`${GITHUB}/fotocull/releases/tag/v${version}`} onClick={openLink}>
          {ts.release} <Icon name="external" />
        </a>
        <a href={GITHUB} onClick={openLink}>
          {ts.author} <Icon name="external" />
        </a>
      </p>
    </div>
  );
}

/** In the system browser: the app's own window never leaves the app. */
function openLink(e: React.MouseEvent<HTMLAnchorElement>) {
  e.preventDefault();
  openUrl(e.currentTarget.href).catch((err) => console.warn("Link not opened:", err));
}

/** A setting: its name left, its control at the right edge. */
function Row({
  label,
  id,
  note,
  title,
  under,
  disabled,
  children,
}: {
  label: string;
  /** Of the control the name is for. */
  id?: string;
  /** What is set now, or what is wrong. */
  note?: string;
  title?: string;
  /** Belongs to the switch above. */
  under?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`settings-row ${under ? "is-under" : ""} ${disabled ? "is-off" : ""}`} title={title}>
      <div className="settings-row__text">
        {id ? <label htmlFor={id}>{label}</label> : <span>{label}</span>}
        {note && <small>{note}</small>}
      </div>
      {children}
    </div>
  );
}

/** A number in range. What is typed stays until the field is left, so "12" can
 * begin with a 1 that is out of range. */
function NumberRow({
  label,
  title,
  unit,
  under,
  value,
  min,
  max,
  onValue,
  ...rest
}: {
  label: string;
  title: string;
  unit: string;
  under?: boolean;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled?: boolean;
  onValue: (v: number) => void;
}) {
  const [typed, setTyped] = useState<string>();
  const id = useId();
  return (
    <Row label={label} id={id} title={title} under={under} disabled={rest.disabled}>
      <span className="settings-number">
        <input
          id={id}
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
          aria-describedby={`${id}-unit`}
          {...rest}
        />
        <span id={`${id}-unit`}>{unit}</span>
      </span>
    </Row>
  );
}

/** Which program opens copied photos. */
function EditorRow() {
  const ts = useT().screens.settings;
  // null: the system's default; undefined: not read yet.
  const [editor, setEditor] = useState<string | null>();
  const [error, setError] = useState<string>();
  const failed = (e: unknown) => setError(String(e));
  useEffect(() => {
    editorProgram().then(setEditor, failed);
  }, []);
  const name = editor ? (editor.split(/[\\/]/).pop() ?? editor) : ts.editorDefault;
  return (
    <Row label={ts.editor} note={error ?? name} title={ts.editorTitle}>
      {editor && (
        <Button size="s" onClick={() => void resetEditor().then(() => setEditor(null), failed)}>
          {ts.editorReset}
        </Button>
      )}
      <Button size="s" outline onClick={() => void pickEditor().then((p) => p && setEditor(p), failed)}>
        {ts.editorPick}
      </Button>
    </Row>
  );
}

/** The previews on disk. */
function CacheRow() {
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

  const shown = size === null ? "..." : formatBytes(size);
  return (
    <Row label={ts.cache} note={canClear ? shown : ts.clearUnavailable(shown)} title={ts.clearTitle}>
      <Button size="s" outline onClick={() => void clear()} disabled={!canClear || clearing || size === 0}>
        {clearing ? ts.clearing : ts.clear}
      </Button>
    </Row>
  );
}
