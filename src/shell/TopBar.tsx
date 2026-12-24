import { useLayoutEffect, useRef } from "react";
import { useAppState, type MediaTab } from "../state/appStore";
import { useExportJob } from "../state/exportJob";
import { useT } from "../i18n";
import { Menu } from "../ui/Menu";
import { Progress } from "../ui/Progress";
import { Segmented } from "../ui/Segmented";
import { activeKeymaps, menuItems, useActiveKeymaps } from "./keymap";
import { Logo } from "./Logo";
import { canOpen, STEPS, stepOf, type Step } from "./steps";
import "./TopBar.css";

/** The logo, the steps, the tools of the step and the "..." menu. */
export function TopBar({ toolsRef }: { toolsRef: (el: HTMLElement | null) => void }) {
  const t = useT();
  const { phase, photos, videos, copyStage } = useAppState();
  const bar = useFit();
  const step = stepOf(phase);
  const clips = step === "choose" && videos.length > 0;
  const copying = copyStage === "copying" && step !== "done";
  const exporting = useExportJob().kind === "running" && step !== "done";
  return (
    <header className="top" ref={bar}>
      <Logo size="bar" />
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

/** How far the tools give way: every word, those but for the ways out, only
 * the last one's, none. `data-tight` says it to the css. */
const TIGHT = ["0", "1", "2", "3"];

/**
 * Take the words from the tools when the bar is too narrow for them, however
 * long they are in this language and whatever else is there. If icons are too
 * wide too, the logotype becomes its aperture and stays so at this width:
 * otherwise the steps would jump from one view to the next.
 */
function useFit() {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    const fits = () => {
      const end = bar.getBoundingClientRect().right - 4;
      return TIGHT.some((tight) => {
        bar.dataset.tight = tight;
        return bar.lastElementChild!.getBoundingClientRect().right <= end;
      });
    };
    let width = -1;
    const fit = () => {
      const now = bar.getBoundingClientRect().width;
      if (now !== width) bar.dataset.logo = "full";
      width = now;
      if (fits() || bar.dataset.logo === "mark") return;
      bar.dataset.logo = "mark";
      fits();
    };
    const ro = new ResizeObserver(fit);
    // The parts change on their own: a longer count, other tools, a copy.
    const watch = () => {
      ro.disconnect();
      [bar, ...bar.children].forEach((el) => ro.observe(el));
      fit();
    };
    const mo = new MutationObserver(watch);
    mo.observe(bar, { childList: true });
    watch();
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, []);
  return ref;
}

/** Photos and clips without a decision, each on its own. */
function useLeft(): Record<MediaTab, number> {
  const { tally, photos, earlier, videos, videoDecisions } = useAppState();
  // Before choosing starts: all that are new.
  if (!tally) return { photos: photos.filter((p) => !p.hash || !earlier[p.hash]).length, videos: videos.length };
  const clips = videos.filter((_, i) => !videoDecisions[i]).length;
  return { photos: tally.left - clips, videos: clips };
}

function StepButton({ step, current, disabled }: { step: Step; current: boolean; disabled: boolean }) {
  const t = useT();
  const { tally, mediaTab, backToResult, showChoose, showDone } = useAppState();
  const byTab = useLeft();
  const open = { card: backToResult, choose: () => showChoose(), done: showDone }[step];
  // Those of the open tab, as in the bar below; elsewhere all of them.
  const left = current ? byTab[mediaTab] : byTab.photos + byTab.videos;
  const kept = tally?.kept ?? 0;
  const note = {
    card: null,
    choose: !disabled && left > 0 && t.choose.left(left),
    done: !disabled && kept > 0 && kept,
  }[step];
  return (
    <button
      type="button"
      className="top__step"
      aria-current={current ? "step" : undefined}
      disabled={disabled}
      onClick={() => !current && open()}
    >
      <Steady>{t[step].step}</Steady>
      {note && (
        <span className="top__note">
          <Steady>{note}</Steady>
        </span>
      )}
    </button>
  );
}

/** As wide as when it is bold: the steps stay in place as the current one
 * changes. */
function Steady({ children }: { children: string | number }) {
  return (
    <span className="top__steady" data-text={children}>
      {children}
    </span>
  );
}

/** Photos or videos, when the card has both, and how many of each are left. */
function MediaSwitch() {
  const t = useT();
  const { photos, mediaTab, setMediaTab } = useAppState();
  const left = useLeft();
  return (
    <Segmented<MediaTab>
      label={t.shell.media}
      options={[
        { value: "photos", label: t.shell.photos, count: left.photos, disabled: photos.length === 0 },
        { value: "videos", label: t.shell.videos, count: left.videos },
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
  return <Menu label={t.shell.menu} items={() => menuItems(activeKeymaps(), t.shell.groups)} />;
}
