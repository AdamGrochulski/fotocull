import { useEffect, useRef, useState } from "react";
import { useAppState } from "../state/appStore";
import { videoSrc } from "../lib/media";
import type { Binding } from "../lib/keys";
import { useKeymap } from "../shell/keymap";
import { RenameField } from "./ReviewScreen";
import { useT } from "../i18n";
import type { Video } from "../types/video";
import "./VideoReviewScreen.css";

/** Video tab: a Tinder-style pass over standalone MP4 clips. Same accept/reject/
 * rename/skip-list model as photos, but the preview is an HTML5 <video>: no
 * zoom, peaking or EXIF (those are photo tools). */
export function VideoReviewScreen() {
  const { videos, videoIndex } = useAppState();
  const clip = videos[videoIndex];
  return clip ? <VideoCard clip={clip} /> : null;
}

function VideoCard({ clip }: { clip: Video }) {
  const t = useT();
  const k = t.grid.video.keys;
  const {
    videos,
    videoIndex,
    videoDecisions,
    nameSuggestions,
    decideVideoCurrent,
    videoPrev,
    goToVideo,
    backToResult,
    undo,
    undoDepth,
    clearVideoAt,
  } = useAppState();

  const existing = videoDecisions[videoIndex];
  const [newName, setNewName] = useState(existing?.newName ?? "");

  // Sync the rename field when the clip or its decision changes (undo).
  useEffect(() => {
    setNewName(existing?.newName ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoIndex, existing]);

  const videoRef = useRef<HTMLVideoElement>(null);

  function accept() {
    decideVideoCurrent("accept", { newName });
  }
  function reject() {
    decideVideoCurrent("reject", { newName });
  }
  function togglePlay() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) void v.play();
    else v.pause();
  }

  const renameRef = useRef<HTMLInputElement>(null);
  // Arrows are left to the focused <video> for scrubbing.
  const keymap: Binding[] = [
    { keys: ["A"], run: accept, hint: { label: k.accept } },
    { keys: ["X", "Delete"], run: reject, hint: { label: k.reject } },
    { keys: ["U", "Backspace", "Mod+Z"], run: () => void undo("videos"), hint: { label: k.undo } },
    { keys: ["["], run: videoPrev, repeat: true, hint: { label: k.prevSkip, keys: ["[", "]"] } },
    { keys: ["]"], run: () => goToVideo(videoIndex + 1), repeat: true },
    {
      keys: ["Space"],
      // A focused <video> handles Space itself.
      run: (e) => ((e.target as HTMLElement | null)?.tagName === "VIDEO" ? false : togglePlay()),
      hint: { label: k.playPause },
    },
    { keys: ["0"], run: () => clearVideoAt(videoIndex), hint: { label: k.clear } },
    { keys: ["N"], run: () => renameRef.current?.focus(), hint: { label: k.rename } },
  ];
  useKeymap(keymap, t.shell.keymaps.videos);

  return (
    <div className="review vreview">
      <header className="review-top">
        <button className="fc-btn" onClick={backToResult}>
          {t.grid.results}
        </button>
        <div className="review-counter">
          <span className="review-counter__now">{videoIndex + 1}</span>
          <span className="review-counter__sep">/</span>
          <span>{videos.length}</span>
        </div>
        <span className="review-top__right">
          <button
            className="fc-btn"
            onClick={videoPrev}
            disabled={videoIndex === 0}
            title={t.grid.video.prevTitle}
          >
            {t.grid.video.prev}
          </button>
          <button
            className="fc-btn"
            onClick={() => goToVideo(videoIndex + 1)}
            disabled={videoIndex >= videos.length - 1}
            title={t.grid.video.skipTitle}
          >
            {t.grid.video.skip}
          </button>
          <button
            className="fc-btn"
            onClick={() => undo("videos")}
            disabled={undoDepth.videos === 0}
            title={t.grid.undoTitle}
          >
            {t.common.undo}
          </button>
        </span>
      </header>

      <div className="review-progress">
        <i style={{ width: `${(videoIndex / videos.length) * 100}%` }} />
      </div>

      <div className="vreview-stage">
        {/* key forces a fresh element per clip so the player resets cleanly. */}
        <video
          key={clip.path}
          ref={videoRef}
          className="vreview-player"
          src={videoSrc(clip.path)}
          controls
          preload="metadata"
        />
      </div>

      <div className="review-meta">
        <span className="review-name">{clip.baseName}</span>
        <span className="review-meta__right">
          <span className="fc-chip fc-chip--raw">MP4</span>
        </span>
      </div>

      <div className="review-controls">
        <RenameField
          value={newName}
          onChange={setNewName}
          suggestions={nameSuggestions}
          onAccept={accept}
          placeholder={t.grid.video.renamePlaceholder(clip.baseName)}
          inputRef={renameRef}
        />
      </div>

      <div className="review-actions">
        <button className="fc-btn fc-btn--reject review-btn" onClick={reject}>
          {t.common.reject}
        </button>
        <button className="fc-btn fc-btn--keep review-btn" onClick={accept}>
          {t.common.accept}
        </button>
      </div>
    </div>
  );
}
