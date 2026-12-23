import { useAppState } from "../state/appStore";
import { folderNote } from "../lib/folders";
import { baseName } from "../lib/paths";
import type { FolderRole } from "../types/fs";
import { UpdateBanner } from "./UpdateBanner";
import { SettingsButton } from "./SettingsDialog";
import { useSettings } from "../state/settings";
import { useT } from "../i18n";
import logotype from "../assets/fotocull-logotyp.svg";
import { Icon } from "./Icon";
import { openUrl } from "@tauri-apps/plugin-opener";
import { version } from "../../package.json";
import "./StartScreen.css";

const GITHUB = "https://github.com/AdamGrochulski";

/** In the system browser: the app's own window never leaves the app. */
function openLink(e: React.MouseEvent<HTMLAnchorElement>) {
  e.preventDefault();
  openUrl(e.currentTarget.href).catch((err) => console.warn("Link not opened:", err));
}

/**
 * Start screen (Stage 1): source and destination folder selection + validation.
 * The media scan (Stage 2) only starts once both valid folders are chosen.
 */
export function StartScreen() {
  const { loading, canProceed, startScan, scanError, folders } = useAppState();
  const t = useT();
  const ts = t.screens.start;

  return (
    <div className="start-screen">
      <div className="start-screen__gear">
        <SettingsButton />
      </div>
      <header className="start-screen__brand">
        <h1 className="start-screen__title">
          <img className="start-screen__logo" src={logotype} alt="fotocull" width={340} height={76} />
        </h1>
        <p className="start-screen__tagline">{ts.tagline}</p>
      </header>

      <UpdateBanner />

      <section className="folder-grid">
        <FolderCard role="source" />
        <FolderCard role="dest" />
      </section>

      {scanError && <div className="start-screen__error">{ts.scanError(scanError)}</div>}

      <button
        className="fc-btn fc-btn--primary start-screen__proceed"
        disabled={!canProceed || loading}
        onClick={startScan}
        title={canProceed ? ts.scan : folders.dest.status?.overlaps ? ts.overlap : ts.needFolders}
      >
        {ts.scan} →
      </button>

      <footer className="start-screen__foot">
        <a href={`${GITHUB}/fotocull/releases/tag/v${version}`} title={ts.release} onClick={openLink}>
          v{version}
        </a>
        <span aria-hidden="true">·</span>
        <a href={GITHUB} title={ts.author} onClick={openLink}>
          GitHub <Icon name="external" />
        </a>
      </footer>
    </div>
  );
}

function FolderCard({ role }: { role: FolderRole }) {
  const { folders, loading, selectFolder, chooseFolder } = useAppState();
  const { settings } = useSettings();
  const ts = useT().screens.start;

  const isSource = role === "source";
  const { path: dir, status } = folders[role];
  const note = folderNote(role, status);
  const mark = note === "ok" ? "ok" : note === "checking" || note === "untested" ? null : "err";
  const label = isSource ? ts.source : ts.dest;
  const buttonLabel = dir ? ts.change : ts.choose;
  const recent = (isSource ? settings.recentSources : settings.recentDests).filter(
    (p) => p !== dir,
  );

  return (
    <div className={`folder-card ${dir && mark ? (mark === "ok" ? "is-valid" : "is-invalid") : ""}`}>
      <div className="folder-card__head">
        <span className="folder-card__label">{label}</span>
        <button className="fc-btn" onClick={() => selectFolder(role)}>
          {buttonLabel}
        </button>
      </div>

      {dir ? (
        <>
          <div className="folder-card__name" title={dir}>
            {baseName(dir)}
          </div>
          <div className="folder-card__path" title={dir}>
            {dir}
          </div>
          <div className={`folder-card__msg ${mark ? `is-${mark}` : ""}`} role="status">
            {mark && <Icon name={mark === "ok" ? "check" : "close"} />} {ts[note]}
          </div>
        </>
      ) : (
        <div className="folder-card__empty">{loading ? "\u00a0" : ts.notSelected}</div>
      )}

      {recent.length > 0 && (
        <div className="folder-card__recent">
          <span className="folder-card__recent-label">{ts.recent}</span>
          {recent.map((p) => (
            <button
              key={p}
              className="folder-card__recent-item"
              onClick={() => chooseFolder(role, p)}
              title={p}
            >
              {baseName(p) || p}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
