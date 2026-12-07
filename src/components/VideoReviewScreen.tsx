import { useEffect, useRef, useState } from "react";
import { useAppState } from "../state/appStore";
import { videoSrc } from "../lib/media";
import { openDestFolder } from "../lib/fs";
import { isTypingTarget } from "../lib/keys";
import { JobProgress } from "./JobProgress";
import { DECISION_KEYS, RenameField, releaseButtonFocus, useUndoKeys } from "./ReviewScreen";
import type { Video } from "../types/video";
import "./VideoReviewScreen.css";

/** Video tab: a Tinder-style pass over standalone MP4 clips. Same accept/reject/
 * rename/skip-list model as photos, but the preview is an HTML5 <video> — no
 * zoom, peaking or EXIF (those are photo tools). */
export function VideoReviewScreen() {
  const { videos, videoIndex } = useAppState();

  if (videoIndex >= videos.length) {
    return <VideoReviewComplete />;
  }
  return <VideoCard clip={videos[videoIndex]} />;
}

function VideoCard({ clip }: { clip: Video }) {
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

  // Latest handlers in a ref so the once-mounted key listener never goes stale.
  const actions = useRef({
    accept,
    reject,
    togglePlay,
    undo: () => {},
    prev: () => {},
    next: () => {},
  });
  actions.current = {
    accept,
    reject,
    togglePlay,
    undo: () => undo("videos"),
    prev: videoPrev,
    next: () => goToVideo(videoIndex + 1),
  };

  // Keyboard: A accept, X/Delete reject, U/Backspace undo, [ ] navigate, Space
  // play/pause. Arrows are left to the focused <video> for scrubbing.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      if (isTypingTarget(el)) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "z" || e.key === "Z")) {
        e.preventDefault();
        if (!e.repeat) actions.current.undo();
        return;
      }
      // Other Ctrl/Cmd/Alt combos belong to the system.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.repeat && DECISION_KEYS.has(e.key) && e.key !== " ") {
        e.preventDefault();
        return;
      }
      // A focused <video> handles Space itself; anywhere else Space would
      // press whatever button was clicked last.
      if (e.key === " " && el?.tagName !== "VIDEO") {
        e.preventDefault();
        if (!e.repeat) actions.current.togglePlay();
        return;
      }
      switch (e.key) {
        case "a":
        case "A":
          e.preventDefault();
          actions.current.accept();
          break;
        case "x":
        case "X":
        case "Delete":
          e.preventDefault();
          actions.current.reject();
          break;
        case "u":
        case "U":
        case "Backspace":
          e.preventDefault();
          actions.current.undo();
          break;
        case "[":
          e.preventDefault();
          actions.current.prev();
          break;
        case "]":
          e.preventDefault();
          actions.current.next();
          break;
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="review vreview">
      <header className="review-top">
        <button className="fc-btn" onClick={backToResult}>
          ← Results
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
            title="Previous without deciding ([)"
          >
            ← Prev
          </button>
          <button
            className="fc-btn"
            onClick={() => goToVideo(videoIndex + 1)}
            disabled={videoIndex >= videos.length - 1}
            title="Next without deciding (])"
          >
            Skip →
          </button>
          <button
            className="fc-btn"
            onClick={() => undo("videos")}
            disabled={undoDepth.videos === 0}
            title="Undo the last decision (U or Ctrl+Z)"
          >
            Undo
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
          placeholder={`Rename… (default: ${clip.baseName})`}
        />
      </div>

      <div className="review-actions">
        <button className="fc-btn fc-btn--reject review-btn" onClick={reject}>
          Reject
        </button>
        <button className="fc-btn fc-btn--primary review-btn" onClick={accept}>
          Accept
        </button>
      </div>

      <div className="review-keys" aria-hidden>
        <span><kbd>A</kbd> accept</span>
        <span><kbd>X</kbd>/<kbd>Del</kbd> reject</span>
        <span><kbd>Backspace</kbd>/<kbd>U</kbd> undo</span>
        <span><kbd>[</kbd>/<kbd>]</kbd> previous / skip</span>
        <span><kbd>Space</kbd> play/pause</span>
      </div>
    </div>
  );
}

function VideoReviewComplete() {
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
  } = useAppState();
  useUndoKeys("videos");

  const accepted = videoDecisions.filter((d) => d?.kind === "accept").length;
  const rejected = videoDecisions.filter((d) => d?.kind === "reject").length;
  const renamed = videoDecisions.filter((d) => d?.kind === "accept" && d.newName).length;
  const photosAccepted = decisions.filter((d) => d?.kind === "accept").length;

  return (
    <div className="review review--done">
      <h2>Videos reviewed</h2>
      <p className="review-done-sub">Reviewed all {videos.length} clip(s).</p>

      <div className="scan-stats">
        <Stat label="Accepted" value={accepted} />
        <Stat label="Rejected" value={rejected} />
        <Stat label="Renamed" value={renamed} />
        <Stat label="Photos kept" value={photosAccepted} />
      </div>

      {copyStage !== "copying" && (
        <>
          <p className="review-note">
            Accepted clips go to <code>video/</code> in <code>{destDir}</code> and
            are recorded in the manifest. Copying also handles any accepted photos.
            The source is never touched.
          </p>
          <div className="review-done-actions">
            <button className="fc-btn" onClick={videoPrev}>
              ← Back to last clip
            </button>
            <button
              className="fc-btn fc-btn--primary"
              onClick={() => void finish()}
              title={pendingCopies === 0 ? "Nothing left to copy: finish the session" : "Copy accepted"}
            >
              {pendingCopies === 0 ? "Finish →" : `Copy ${pendingCopies} accepted →`}
            </button>
          </div>
        </>
      )}

      {copyStage === "copying" && (
        <JobProgress
          label="Copying"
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
            Copied {(copyReport?.copied ?? 0) + (videoReport?.copied ?? 0)} item(s).
          </p>
          <button
            className="fc-btn"
            onClick={() => void openDestFolder().catch((err) => console.error(err))}
            disabled={!destDir}
          >
            Open folder
          </button>
        </div>
      )}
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
