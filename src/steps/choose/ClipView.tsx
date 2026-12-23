import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../i18n";
import type { Binding } from "../../lib/keys";
import { tabMovesOn } from "../../lib/keys";
import { DECIDE_KEYS } from "../../lib/keyStyle";
import { videoSrc } from "../../lib/media";
import { useKeymap } from "../../shell/keymap";
import { TopTools } from "../../shell/slots";
import { useAppState } from "../../state/appStore";
import { useSettings } from "../../state/settings";
import type { DecisionKind } from "../../types/review";
import type { Video } from "../../types/video";
import { Button } from "../../ui/Button";
import { Bar, BarNav, Verdict } from "./Bar";
import { CopyNote } from "./PhotoActions";
import { NameEdit, type NameEditHandle } from "./NameEdit";
import { SessionLine } from "./SessionLine";
import { useStable } from "./useStable";
import "./ClipView.css";

/** The new name of a clip: part of its decision, or a draft without one. */
function useClipName(index: number) {
  const { videos, videoDecisions, draftFor, keepClipDraft, changeAttrs } = useAppState();
  const existing = videoDecisions[index];
  const shown = () => existing?.newName ?? draftFor(videos[index]?.hash)?.newName ?? "";
  const [name, setName] = useState(shown);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setName(shown()), [index, existing]);
  function save(newName: string) {
    if (newName === name) return;
    if (existing) return changeAttrs("videos", index, { includeArw: false, newName });
    keepClipDraft(index, newName);
    setName(newName);
  }
  return [name, save] as const;
}

/** One clip in the browser's own player, with the photos' bar and keys. Space
 * plays; zoom, focus and EXIF are for photos. */
export function ClipView({ clip }: { clip: Video }) {
  const app = useAppState();
  const { videos, videoIndex: index, videoDecisions } = app;
  const t = useT();
  const k = t.choose.keys;
  const { settings } = useSettings();
  const keys = useMemo(() => {
    const d = DECIDE_KEYS[settings.keyStyle];
    return { ...d, keep: d.keep.filter((key) => key !== "Space") };
  }, [settings.keyStyle]);
  const [newName, saveName] = useClipName(index);
  const copy = clip.hash ? app.copyState[clip.hash] : undefined;
  const decision = videoDecisions[index];

  const player = useRef<HTMLVideoElement>(null);
  const name = useRef<NameEditHandle>(null);
  const decide = (kind: DecisionKind) => app.decideVideoCurrent(kind, { newName });
  const goTo = useStable(app.goToVideo);

  // Reached with Tab, the player keeps its own keys: arrows seek and change
  // the volume there, Space plays.
  const unlessPlayer = (run: () => void) => (e: KeyboardEvent) =>
    e.target === player.current && tabMovesOn(e.target) ? false : run();
  const keymap: Binding[] = [
    { keys: keys.keep, run: unlessPlayer(() => decide("accept")), hint: { label: t.choose.keep } },
    { keys: keys.reject, run: unlessPlayer(() => decide("reject")), hint: { label: t.choose.reject } },
    { keys: keys.next, run: unlessPlayer(() => app.goToVideo(index + 1)), repeat: true, hint: { label: k.next } },
    { keys: keys.previous, run: unlessPlayer(app.videoPrev), repeat: true, hint: { label: k.previous } },
    {
      keys: ["Space"],
      run: unlessPlayer(() => {
        const v = player.current;
        if (v?.paused) void v.play();
        else v?.pause();
      }),
      hint: { label: k.play },
    },
    { keys: ["U", "Backspace", "Mod+Z"], run: () => void app.undo("videos"), hint: { label: t.common.undo } },
    { keys: ["0"], run: () => app.clearVideoAt(index), hint: { label: k.clear } },
    { keys: ["N"], run: () => name.current?.edit(), hint: { label: k.rename } },
  ];
  useKeymap(keymap, t.shell.keymaps.videos);

  const session = useMemo(() => videos.map((_, i) => i), [videos]);
  return (
    <div className="clip">
      <TopTools>
        <Button size="s" icon="reset" onClick={() => app.undo("videos")} disabled={app.undoDepth.videos === 0} title={t.choose.tools.undoTitle}>
          {t.common.undo}
        </Button>
      </TopTools>
      {/* A fresh element per clip, so the player starts clean. */}
      <video key={clip.path} ref={player} src={videoSrc(clip.path)} controls preload="metadata" aria-label={clip.baseName} />
      <SessionLine items={session} decisions={videoDecisions} current={index} onGo={goTo} />
      <Bar
        info={
          <>
            <div className="bar__name">
              <NameEdit key={clip.path} ref={name} original={clip.baseName} name={newName} locked={!!copy} onSave={saveName} />
            </div>
            <div className="info__line">MP4</div>
          </>
        }
        nav={
          <BarNav
            number={index + 1}
            total={videos.length}
            keys={keys}
            onPrevious={index > 0 ? app.videoPrev : undefined}
            onNext={index < videos.length - 1 ? () => app.goToVideo(index + 1) : undefined}
          />
        }
      >
        {copy ? (
          <CopyNote copy={copy} />
        ) : (
          <Verdict decision={decision} keys={keys} onReject={() => decide("reject")} onKeep={() => decide("accept")} />
        )}
      </Bar>
    </div>
  );
}
