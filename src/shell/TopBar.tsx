import { useAppState, type MediaTab } from "../state/appStore";
import { useExportJob } from "../state/exportJob";
import { useT } from "../i18n";
import { Menu } from "../ui/Menu";
import { Progress } from "../ui/Progress";
import { Segmented } from "../ui/Segmented";
import { activeKeymaps, menuItems, useActiveKeymaps } from "./keymap";
import { Mark } from "./Mark";
import { canOpen, STEPS, stepOf, type Step } from "./steps";
import "./TopBar.css";

/** The aperture, the steps, the tools of the step and the "..." menu. */
export function TopBar({ toolsRef }: { toolsRef: (el: HTMLElement | null) => void }) {
  const t = useT();
  const { phase, photos, videos, copyStage } = useAppState();
  const step = stepOf(phase);
  const clips = step === "choose" && videos.length > 0;
  const copying = copyStage === "copying" && step !== "done";
  const exporting = useExportJob().kind === "running" && step !== "done";
  return (
    <header className={`top ${clips || copying || exporting ? "is-full" : ""}`}>
      <Mark />
      <nav className="top__steps" aria-label={t.shell.steps}>
        {STEPS.map((s) => (
          <StepButton key={s} step={s} current={s === step} disabled={!canOpen(s, phase, photos.length + videos.length)} />
        ))}
      </nav>
      {clips && <MediaSwitch />}
      <span className="top__space" />
      {copying && <CopyNote />}
      {exporting && <ExportNote />}
      <div className="top__tools" ref={toolsRef} />
      <MoreMenu />
    </header>
  );
}

function StepButton({ step, current, disabled }: { step: Step; current: boolean; disabled: boolean }) {
  const t = useT();
  const { tally, backToResult, showChoose, showDone } = useAppState();
  const open = { card: backToResult, choose: () => showChoose(), done: showDone }[step];
  const note =
    disabled || !tally
      ? null
      : step === "choose"
        ? tally.left > 0 && t.choose.left(tally.left)
        : step === "done" && tally.kept > 0 && tally.kept;
  return (
    <button
      type="button"
      className="top__step"
      aria-current={current ? "step" : undefined}
      disabled={disabled}
      onClick={() => !current && open()}
    >
      {t[step].step}
      {note && <span className="top__note">{note}</span>}
    </button>
  );
}

/** Photos or videos, when the card has both. */
function MediaSwitch() {
  const t = useT();
  const { photos, mediaTab, setMediaTab } = useAppState();
  return (
    <Segmented<MediaTab>
      label={t.shell.media}
      options={[
        { value: "photos", label: t.shell.photos, disabled: photos.length === 0 },
        { value: "videos", label: t.shell.videos },
      ]}
      value={mediaTab}
      onChange={setMediaTab}
    />
  );
}

/** The copy that goes on while the user is elsewhere; a click leads to it. */
function CopyNote() {
  const t = useT();
  const { copyProgress, showDone } = useAppState();
  return (
    <button type="button" className="top__copy" onClick={showDone} title={t.shell.copyingTitle}>
      <Progress
        compact
        label={t.shell.copying}
        done={copyProgress?.done ?? 0}
        total={copyProgress?.total ?? 0}
        bytesDone={copyProgress?.bytesDone}
        bytesTotal={copyProgress?.bytesTotal}
      />
    </button>
  );
}

/** The same for an export. */
function ExportNote() {
  const t = useT().done.send;
  const { showDone } = useAppState();
  const job = useExportJob();
  if (job.kind !== "running") return null;
  return (
    <button type="button" className="top__copy" onClick={showDone} title={t.progressTitle}>
      <Progress
        key={job.jobId}
        compact
        label={t.progress}
        done={job.progress?.done ?? 0}
        total={job.progress?.total ?? 0}
        bytesDone={job.progress?.bytesDone}
        bytesTotal={job.progress?.bytesTotal}
      />
    </button>
  );
}

/** Everything with a `menu` in the keymaps in use. */
function MoreMenu() {
  const t = useT();
  useActiveKeymaps();
  return <Menu label={t.shell.menu} items={() => menuItems(activeKeymaps())} />;
}
