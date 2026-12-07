import { useEffect, useRef, useState } from "react";
import { useAppState } from "../state/appStore";
import { videoSrc } from "../lib/media";
import { openDestFolder } from "../lib/fs";
import { hintOnly, type Binding } from "../lib/keys";
import { JobProgress } from "./JobProgress";
import { KeyLegend, useKeymap } from "./KeyLegend";
import { RenameField, releaseButtonFocus } from "./ReviewScreen";
import { useT } from "../i18n";
import type { Video } from "../types/video";
import "./VideoReviewScreen.css";

/** Video tab: a Tinder-style pass over standalone MP4 clips. Same accept/reject/
 * rename/skip-list model as photos, but the preview is an HTML5 <video>: no
 * zoom, peaking or EXIF (those are photo tools). */
export function VideoReviewScreen() {
  const { videos, videoIndex } = useAppState();

  if (videoIndex >= videos.length) {
    return <VideoReviewComplete />;
  }
  return <VideoCard clip={videos[videoIndex]} />;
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
    releaseButtonFocus();
    decideVideoCurrent("accept", { newName });
  }
  function reject() {
    releaseButtonFocus();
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
    { keys: ["X", "Delete"], run: reject, hint: { label: k.reject, keys: ["X", "Delete"] } },
    { keys: ["U", "Backspace", "Mod+Z"], run: () => void undo("videos"), hint: { label: k.undo, keys: ["U"] } },
    { keys: ["["], run: videoPrev, repeat: true, hint: { label: k.prevSkip, keys: ["[", "]"] } },
    { keys: ["]"], run: () => goToVideo(videoIndex + 1), repeat: true },
    {
      keys: ["Space"],
      // A focused <video> handles Space itself; anywhere else Space would
      // press whatever button was clicked last.
      run: (e) => ((e.target as HTMLElement | null)?.tagName === "VIDEO" ? false : togglePlay()),
      hint: { label: k.playPause },
    },
    hintOnly(k.undo, ["Backspace", "Mod+Z"]),
    { keys: ["0"], run: () => clearVideoAt(videoIndex), hint: { label: k.clear, more: true } },
    { keys: ["N"], run: () => renameRef.current?.focus(), hint: { label: k.rename, more: true } },
  ];
  useKeymap(keymap);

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
        <button className="fc-btn fc-btn--primary review-btn" onClick={accept}>
          {t.common.accept}
        </button>
      </div>

      <KeyLegend bindings={keymap} />
    </div>
  );
}

function VideoReviewComplete() {
  const t = useT();
  const k = t.grid.video.keys;
  const tx = t.grid.video.done;
  const {
    videos,
    videoDecisions,
    decisions,
    destDir,
    videoPrev,
    copyStage,
    copyProgress,
    copyReport,
    videoReport,
    pendingCopies,
    finish,
    cancelCopy,
    cancelling,
    undo,
  } = useAppState();
  const idle = copyStage !== "copying";
  const keymap: Binding[] = [
    {
      keys: ["Enter"],
      run: () => (idle ? void finish() : false),
      hint: idle ? { label: pendingCopies === 0 ? k.finish : k.copy } : undefined,
    },
    { keys: ["U", "Backspace", "Mod+Z"], run: () => void undo("videos"), hint: { label: k.undo, keys: ["U"] } },
    { keys: ["["], run: videoPrev, hint: { label: k.lastClip } },
  ];
  useKeymap(keymap);

  const accepted = videoDecisions.filter((d) => d?.kind === "accept").length;
  const rejected = videoDecisions.filter((d) => d?.kind === "reject").length;
  const renamed = videoDecisions.filter((d) => d?.kind === "accept" && d.newName).length;
  const photosAccepted = decisions.filter((d) => d?.kind === "accept").length;

  return (
    <div className="review review--done">
      <h2>{tx.title}</h2>
      <p className="review-done-sub">{tx.sub(videos.length)}</p>

      <div className="scan-stats">
        <Stat label={tx.accepted} value={accepted} />
        <Stat label={tx.rejected} value={rejected} />
        <Stat label={tx.renamed} value={renamed} />
        <Stat label={tx.photosKept} value={photosAccepted} />
      </div>

      {copyStage !== "copying" && (
        <>
          <p className="review-note">
            {tx.noteTo} <code>video/</code> {tx.noteIn} <code>{destDir}</code> {tx.noteRest}
          </p>
          <div className="review-done-actions">
            <button className="fc-btn" onClick={videoPrev}>
              {tx.back}
            </button>
            <button
              className="fc-btn fc-btn--primary"
              onClick={() => void finish()}
              title={pendingCopies === 0 ? tx.finishTitle : tx.copyTitle}
            >
              {pendingCopies === 0 ? tx.finish : tx.copy(pendingCopies)}
            </button>
          </div>
        </>
      )}

      {copyStage === "copying" && (
        <JobProgress
          label={t.grid.copying}
          done={copyProgress?.done ?? 0}
          total={copyProgress?.total ?? pendingCopies}
          bytesDone={copyProgress?.bytesDone}
          bytesTotal={copyProgress?.bytesTotal}
          current={copyProgress?.current}
          onCancel={cancelCopy}
          cancelling={cancelling}
        />
      )}

      {copyStage === "done" && (
        <div className="review-done-actions">
          <p className="review-note">
            {tx.copied((copyReport?.copied ?? 0) + (videoReport?.copied ?? 0))}
          </p>
          <button
            className="fc-btn"
            onClick={() => void openDestFolder().catch((err) => console.error(err))}
            disabled={!destDir}
          >
            {tx.openFolder}
          </button>
        </div>
      )}
      <KeyLegend bindings={keymap} />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="scan-stat">
      <div className="scan-stat__value">{value}</div>
      <div className="scan-stat__label">{label}</div>
    </div>
  );
}
