import { useMemo } from "react";
import { EventDialog } from "../components/EventDialog";
import { SettingsDialog } from "../components/SettingsDialog";
import type { Binding } from "../lib/keys";
import { useAppState } from "../state/appStore";
import { openEventDialog } from "../state/eventDialog";
import { useSettings } from "../state/settings";
import { CardStep } from "../steps/card/CardStep";
import { ChooseStep } from "../steps/choose/ChooseStep";
import { DoneStep } from "../steps/done/DoneStep";
import { useT } from "../i18n";
import { Button } from "../ui/Button";
import { openShellDialog, ShellDialogs } from "./dialogs";
import { BodyBoundary } from "./ErrorBoundary";
import { useKeymap } from "./keymap";
import { FrameProvider, useFrameState } from "./slots";
import { stepOf } from "./steps";
import { TopBar } from "./TopBar";
import "./Shell.css";

const BODY = { card: CardStep, choose: ChooseStep, done: DoneStep };

/** The one frame of the app: top bar, the step, session line, bottom bar. */
export function Shell() {
  const { phase, shootPhotos, backToResult } = useAppState();
  const { openSettings } = useSettings();
  const t = useT();
  const { frame, setTools, setLine, setBar } = useFrameState();
  const { tools, line, bar } = frame.slots;
  const { solo, setSolo } = frame;
  const value = useMemo(
    () => ({ slots: { tools, line, bar }, solo, setSolo }),
    [tools, line, bar, solo, setSolo],
  );
  const step = stepOf(phase);
  const Body = BODY[step];
  const scanned = phase !== "setup" && phase !== "scanning";

  const keys: Binding[] = [
    ...(scanned
      ? [
          { keys: ["E"], run: () => openEventDialog(), hint: { label: t.event.keys.event }, menu: {} },
          {
            keys: [],
            run: () => openShellDialog("shootReport"),
            hint: { label: t.shell.shootReport },
            menu: { disabled: shootPhotos.length === 0 },
          },
        ]
      : []),
    { keys: ["Mod+,"], run: openSettings, hint: { label: t.common.settings }, menu: {} },
    { keys: ["?"], run: () => openShellDialog("shortcuts"), hint: { label: t.shell.shortcuts }, menu: {} },
  ];
  useKeymap(keys, t.shell.keymaps.everywhere, { base: true });

  return (
    <FrameProvider value={value}>
      <div className={`shell ${solo ? "is-solo" : ""}`}>
        <TopBar toolsRef={setTools} />
        <main className={`shell__body shell__body--${step}`}>
          <BodyBoundary key={step} onCard={scanned && step !== "card" ? backToResult : undefined}>
            <Body />
          </BodyBoundary>
        </main>
        <SaveWarning />
        <div className="shell__line" ref={setLine} />
        <div className="shell__bar" ref={setBar} />
      </div>
      <SettingsDialog />
      <EventDialog />
      <ShellDialogs />
    </FrameProvider>
  );
}

/** Decisions couldn't be written to the destination (a synced folder offline,
 * a drive pulled out). They stay in memory meanwhile. */
function SaveWarning() {
  const { sessionError, retrySave } = useAppState();
  const ts = useT().screens.save;
  if (!sessionError) return null;
  return (
    <div className="shell__warning" role="alert">
      <span>{ts.failed}</span>
      <Button size="s" outline onClick={() => void retrySave()} title={sessionError}>
        {ts.tryAgain}
      </Button>
    </div>
  );
}
