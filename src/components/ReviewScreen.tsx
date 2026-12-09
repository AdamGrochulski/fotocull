import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type Ref,
  type RefObject,
  useImperativeHandle,
} from "react";
import { useAppState, COMPARE_MAX } from "../state/appStore";
import { sanitizeName } from "../lib/names";
import { digitOf, hintOnly, SHIFT_DIGITS, type Binding } from "../lib/keys";
import { KeyLegend, useKeymap } from "./KeyLegend";
import { useSettings } from "../state/settings";
import { attrsFor, type Attrs } from "../state/decisions";
import { useBursts } from "../state/useBursts";
import {
  assetUrl,
  exposureLabel,
  getPreview,
  requestPreviews,
  previewMissing,
  retryPreview,
  usePreview,
  usePreviewError,
  type PreviewInfo,
} from "../lib/previews";
import { previewFrames, thumbFrames } from "../lib/frames";
import { PhotoViewer, type PhotoViewerHandle } from "./PhotoViewer";
import { GridView } from "./GridView";
import { JobProgress } from "./JobProgress";
import { openInEditor } from "../lib/editor";
import { useFaces } from "../state/faces";
import { AdjustPanel, useAdjustView, type AdjustTarget } from "./AdjustPanel";
import { SettingsButton } from "./SettingsDialog";
import { EventButton } from "./EventDialog";
import { CategoryPicker, FaceChips, LabelChips } from "./Labels";
import { CaptureTime, ClockFix } from "./ClockFix";
import { openEventDialog } from "../state/eventDialog";
import { useT } from "../i18n";
import type { MediaMeta, Photo } from "../types/photo";
import { Icon } from "./Icon";
import "./ReviewScreen.css";

/** Photos ahead of / behind the current one that get previews generated and
 * decoded in advance, so moving through them is a redraw, not a load. */
const PREFETCH_AHEAD = 6;
const PREFETCH_BEHIND = 3;

/**
 * Keep the photo at `index` and its neighbours ready: previews generated (the
 * current one first, on its own, so it never waits for the rest) and decoded
 * into the frame cache.
 */
function useNeighbourPrefetch(photos: Photo[], index: number) {
  useEffect(() => {
    let cancelled = false;
    const req = (p?: Photo) =>
      p?.hash && p.jpgPath ? [{ hash: p.hash, path: p.jpgPath }] : [];
    const ahead: Photo[] = [];
    for (let d = 1; d <= PREFETCH_AHEAD; d++) if (photos[index + d]) ahead.push(photos[index + d]);
    for (let d = 1; d <= PREFETCH_BEHIND; d++) if (photos[index - d]) ahead.push(photos[index - d]);

    const decode = (list: Photo[]) => {
      if (cancelled) return;
      const infos = list.map((p) => getPreview(p.hash)).filter((i): i is PreviewInfo => !!i);
      thumbFrames.prefetch(infos.map((i) => assetUrl(i.thumb)));
      previewFrames.prefetch(infos.map((i) => assetUrl(i.preview)));
    };
    void (async () => {
      await requestPreviews(req(photos[index]));
      decode([photos[index]]);
      await requestPreviews(ahead.flatMap(req));
      decode(ahead);
    })();
    return () => {
      cancelled = true;
    };
  }, [photos, index]);
}

/** After a mouse click on Accept/Reject the button keeps focus, and the next
 * Enter or Space would press it again on the following photo. Drop it. */
export function releaseButtonFocus() {
  const el = document.activeElement;
  if (el instanceof HTMLButtonElement) el.blur();
}

export function ReviewScreen() {
  const { photos, reviewIndex, reviewMode } = useAppState();

  // The compare grid takes over the whole review area.
  if (reviewMode === "compare") {
    return <CompareView />;
  }
  if (reviewMode === "grid" && photos.length > 0) {
    return <GridView />;
  }

  // Past the last photo → review is complete.
  if (reviewIndex >= photos.length) {
    return <ReviewComplete />;
  }

  return <ReviewCard photo={photos[reviewIndex]} />;
}

function ReviewCard({ photo }: { photo: Photo }) {
  const {
    photos,
    reviewIndex,
    decisions,
    nameSuggestions,
    decideCurrent,
    reviewPrev,
    reviewNext,
    backToResult,
    reviewMode,
    compareSet,
    startCompareSelect,
    openCompare,
    cancelCompare,
    showGrid,
    decideMany,
    copyState,
    copyStage,
    copyProgress,
    cancelCopy,
    cancelling,
    earlier,
    reviewTotal,
    photoNumber,
    restorePhotos,
    toggleAddRaw,
    undo,
    undoDepth,
    draftFor,
    keepDraft,
    toggleLabelKey,
    resetLabels,
    groupSuggested,
    acceptGroup,
    dismissGroup,
    categoryList,
  } = useAppState();
  const t = useT();
  const lbl = t.review.keys;
  const tx = t.review.single;
  const te = t.event;
  /** The list of every category (K) is open. */
  const [picker, setPicker] = useState(false);
  /** Face boxes over the photo (B); stays on from photo to photo. */
  const [showFaces, setShowFaces] = useState(false);
  /** The correction panel (D), what it edits, and "before" (\\). */
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustWanted, setAdjustWanted] = useState<AdjustTarget>();
  const [before, setBefore] = useState(false);
  const adjustView = useAdjustView(reviewIndex, adjustWanted, before);
  // "This photo only" is for one photo; a category stays chosen.
  useEffect(() => setAdjustWanted((w) => (w === "photo" ? undefined : w)), [reviewIndex]);
  const faces = useFaces(photo.hash);
  /** The camera clock correction (T) is open. */
  const [clockFix, setClockFix] = useState(false);
  const selecting = reviewMode === "select";
  // Copied (or being copied) this session: shown, but its decision is final.
  const copyStatus = photo.hash ? copyState[photo.hash] : undefined;
  // From an earlier session (opened from its grid filter).
  const earlierStatus = photo.hash && !copyStatus ? earlier[photo.hash] : undefined;

  const existing = decisions[reviewIndex];
  const hasArw = !!photo.arwPath;
  const hasJpg = !!photo.jpgPath;

  const { settings, updateView } = useSettings();
  const shown = () => attrsFor(existing, draftFor(photo.hash), hasArw, settings.defaultArw);
  const [includeArw, setIncludeArw] = useState(() => shown().includeArw);
  const [newName, setNewName] = useState(() => shown().newName);
  const typed = useRef({ includeArw, newName });
  typed.current = { includeArw, newName };
  const zoomLock = settings.view.zoomLock;
  const navArrows = settings.arrowKeys === "navigate";
  const preview = usePreview(photo.hash);
  const previewError = usePreviewError(photo.hash);
  useNeighbourPrefetch(photos, reviewIndex);
  const decidedCount = useMemo(
    () => decisions.filter((d, i) => d && photoNumber(i) > 0).length,
    [decisions, photoNumber],
  );

  function toggleZoomLock() {
    updateView({ zoomLock: !zoomLock });
  }
  function toggleHistogram() {
    updateView({ histogram: !settings.view.histogram });
  }

  // Name and ARW choice brought over from the previous frame of the burst.
  const { burstOf } = useBursts();
  const left = useRef<{ index: number; attrs: Attrs; hasArw: boolean } | null>(null);
  const [carried, setCarried] = useState<Attrs | null>(null);

  // Sync inputs when the photo or its decision changes (stepping back, undo).
  // Moving forward inside a burst carries the name and ARW choice along;
  // leaving a photo undecided keeps what was typed for it.
  useEffect(() => {
    let a = shown();
    const prev = left.current;
    let carry: Attrs | null = null;
    if (
      settings.carryInBurst &&
      !existing &&
      !draftFor(photo.hash) &&
      prev &&
      reviewIndex > prev.index &&
      burstOf[reviewIndex] === burstOf[prev.index]
    ) {
      // A frame without an ARW says nothing about this one's.
      const c = {
        newName: prev.attrs.newName,
        includeArw: hasArw && prev.hasArw ? prev.attrs.includeArw : a.includeArw,
      };
      if (c.newName !== a.newName || c.includeArw !== a.includeArw) carry = c;
    }
    if (carry) a = carry;
    setIncludeArw(a.includeArw);
    setNewName(a.newName);
    setCarried(carry);
    const index = reviewIndex;
    return () => {
      const now = typed.current;
      left.current = { index, attrs: now, hasArw };
      // Carried and left as it was: not a choice made for this photo.
      const untouched = carry && now.newName === carry.newName && now.includeArw === carry.includeArw;
      keepDraft(index, untouched ? null : now);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewIndex, existing]);

  const showCarried =
    !!carried && carried.newName === newName && carried.includeArw === includeArw;
  function dropCarried() {
    setNewName("");
    setIncludeArw(settings.defaultArw && hasArw);
    setCarried(null);
  }

  const viewerRef = useRef<PhotoViewerHandle>(null);

  function accept() {
    releaseButtonFocus();
    decideCurrent("accept", { includeArw, newName });
  }
  function reject() {
    releaseButtonFocus();
    decideCurrent("reject", { includeArw, newName });
  }

  const renameRef = useRef<HTMLInputElement>(null);
  const viewer = () => viewerRef.current;
  const nav = navArrows;
  // One table for the keys and the legend. With "navigate" arrows, ← and →
  // only move; A and X decide.
  const keymap: Binding[] = [
    {
      keys: nav ? ["X", "Delete"] : ["ArrowLeft", "X", "Delete"],
      run: reject,
      hint: { label: lbl.reject, keys: nav ? ["X"] : ["ArrowLeft", "X"] },
    },
    {
      keys: nav ? ["A", "Space"] : ["ArrowRight", "A", "Space"],
      run: accept,
      hint: { label: lbl.accept, keys: nav ? ["A"] : ["ArrowRight", "A"] },
    },
    {
      keys: nav ? ["ArrowLeft", "["] : ["["],
      run: reviewPrev,
      repeat: true,
      hint: nav ? { label: lbl.previous, keys: ["ArrowLeft"] } : undefined,
    },
    {
      keys: nav ? ["ArrowRight", "]"] : ["]"],
      run: reviewNext,
      repeat: true,
      hint: nav ? { label: lbl.next, keys: ["ArrowRight"] } : undefined,
    },
    { keys: ["U", "Backspace", "Mod+Z"], run: () => void undo("photos"), hint: { label: lbl.undo, keys: ["U"] } },
    { keys: ["G"], run: () => (selecting ? false : showGrid()), hint: { label: lbl.grid } },
    { keys: ["1"], run: () => viewer()?.actual(), hint: { label: "100%" } },
    {
      keys: SHIFT_DIGITS,
      run: (e) => toggleLabelKey([reviewIndex], digitOf(e) ?? 0),
      hint: { label: te.keys.categories, keys: ["Shift+1-9"] },
    },
    { keys: ["Shift+0"], run: () => resetLabels([reviewIndex]), hint: { label: te.keys.resetAuto, more: true } },
    { keys: ["K"], run: () => setPicker(true), hint: { label: te.keys.pick, more: true } },
    { keys: ["E"], run: () => openEventDialog(), hint: { label: te.keys.event, more: true } },
    { keys: ["T"], run: () => setClockFix(true), hint: { label: te.clock.key, more: true } },
    {
      keys: ["Y"],
      run: (e) => (groupSuggested[reviewIndex] ? (e.shiftKey ? dismissGroup : acceptGroup)([reviewIndex]) : false),
      hint: { label: te.faces.keyAccept, more: true },
    },
    hintOnly(te.faces.keyDismiss, ["Shift+Y"]),
    { keys: ["B"], run: () => setShowFaces((v) => !v), hint: { label: te.faces.keyBoxes, more: true } },
    { keys: ["D"], run: () => (hasJpg ? setAdjustOpen((v) => !v) : false), hint: { label: te.adjust.key, more: true } },
    { keys: ["\\"], run: () => setBefore((v) => !v), hint: { label: te.adjust.keyBefore, more: true } },
    {
      keys: ["O"],
      run: () => void openInEditor([photos[reviewIndex]?.hash], t.review.editor),
      hint: { label: t.review.editor.key, more: true },
    },
    hintOnly(lbl.accept, ["Space"]),
    hintOnly(lbl.undo, ["Backspace", "Mod+Z"]),
    hintOnly(lbl.previousNext, ["[", "]"]),
    {
      keys: ["0"],
      run: () => decideMany([reviewIndex], null),
      hint: { label: lbl.clear, more: true },
    },
    {
      keys: ["R"],
      run: () =>
        earlierStatus === "noRaw"
          ? toggleAddRaw([reviewIndex])
          : hasArw && !earlierStatus && setIncludeArw((v) => !v),
      hint: { label: "ARW", more: true },
    },
    { keys: ["N"], run: () => renameRef.current?.focus(), hint: { label: lbl.rename, more: true } },
    {
      keys: ["C"],
      run: () => (selecting ? openCompare() : startCompareSelect()),
      hint: { label: lbl.compare, more: true },
    },
    { keys: ["Escape"], run: () => (selecting ? cancelCompare() : false) },
    { keys: ["P"], run: () => viewer()?.togglePeaking(), hint: { label: lbl.peaking, more: true } },
    { keys: ["J"], run: () => viewer()?.toggleClipping(), hint: { label: lbl.clipping, more: true } },
    { keys: ["H"], run: toggleHistogram, hint: { label: lbl.histogram, more: true } },
    { keys: ["F"], run: () => viewer()?.fit(), hint: { label: lbl.fit, more: true } },
    { keys: ["L"], run: toggleZoomLock, hint: { label: lbl.lockZoom, more: true } },
    {
      keys: ["+", "="],
      run: () => viewer()?.zoomIn(),
      repeat: true,
      hint: { label: lbl.zoom, keys: ["+", "-"], more: true },
    },
    { keys: ["-", "_"], run: () => viewer()?.zoomOut(), repeat: true },
  ];
  useKeymap(keymap);


  return (
    <div className="review">
      <header className="review-top">
        <button className="fc-btn" onClick={backToResult}>
          ← {tx.results}
        </button>
        <div className="review-counter">
          <span className="review-counter__now">{photoNumber(reviewIndex) || tx.earlier}</span>
          <span className="review-counter__sep">/</span>
          <span>{reviewTotal}</span>
        </div>
        {copyStage === "copying" && (
          <JobProgress
            compact
            label={tx.copyingJob}
            done={copyProgress?.done ?? 0}
            total={copyProgress?.total ?? 0}
            bytesDone={copyProgress?.bytesDone}
            bytesTotal={copyProgress?.bytesTotal}
            onCancel={cancelCopy}
            cancelling={cancelling}
          />
        )}
        <span className="review-top__right">
          <button
            className="fc-btn"
            onClick={showGrid}
            disabled={selecting}
            title={tx.gridTitle}
          >
            <Icon name="grid" /> {tx.grid}
          </button>
          <button
            className="fc-btn"
            onClick={startCompareSelect}
            disabled={selecting}
            title={tx.compareTitle}
          >
            <Icon name="compare" /> {tx.compare}
          </button>
          <button
            className="fc-btn"
            onClick={() => undo("photos")}
            disabled={undoDepth.photos === 0}
            title={tx.undoTitle}
          >
            {t.common.undo}
          </button>
          <EventButton />
          <SettingsButton />
        </span>
      </header>

      <div className="review-progress">
        <i style={{ width: `${reviewTotal ? (decidedCount / reviewTotal) * 100 : 0}%` }} />
      </div>

      {hasJpg ? (
        previewError ? (
          <div className="review-stage">
            <PreviewFailed photo={photo} />
          </div>
        ) : (
          <PhotoViewer
            ref={viewerRef}
            previewSrc={preview && assetUrl(preview.preview)}
            thumbSrc={preview && assetUrl(preview.thumb)}
            originalSrc={photo.jpgPath && assetUrl(photo.jpgPath)}
            onPreviewFailed={() => previewMissing(photo.hash, photo.jpgPath)}
            width={preview?.width}
            height={preview?.height}
            orientation={photo.meta?.orientation}
            label={photo.baseName}
            lockView={zoomLock}
            onToggleLock={toggleZoomLock}
            keepTools
            showHistogram={settings.view.histogram}
            onToggleHistogram={toggleHistogram}
            faceBoxes={showFaces ? faces : undefined}
            adjust={adjustView.shown}
          >
            {before && adjustView.applied && <span className="pv-before">{te.adjust.before}</span>}
            {adjustOpen && (
              <AdjustPanel
                index={reviewIndex}
                wanted={adjustWanted}
                onTarget={setAdjustWanted}
                before={before}
                onBefore={() => setBefore((b) => !b)}
                onClose={() => setAdjustOpen(false)}
              />
            )}
          </PhotoViewer>
        )
      ) : (
        <div className="review-stage">
          <div className="review-noimg">
            {tx.arwOnly}
            <br />
            {tx.arwOnlyCopies}
          </div>
        </div>
      )}

      {selecting && (
        <div className="review-selectbar">
          <span className="review-selectbar__hint">
            {tx.pickHint(COMPARE_MAX)}
          </span>
          <span className="review-selectbar__count">
            {compareSet.length}/{COMPARE_MAX}
          </span>
          <button className="fc-btn" onClick={cancelCompare}>
            {t.common.cancel}
          </button>
          <button
            className="fc-btn fc-btn--primary"
            onClick={openCompare}
            disabled={compareSet.length < 2}
            title={compareSet.length < 2 ? tx.pickMore : tx.openCompare}
          >
            {tx.compareN(compareSet.length)} →
          </button>
        </div>
      )}

      <Filmstrip />

      <div className="review-info">
        <span className="review-name">{photo.baseName}</span>
        <CaptureTime photo={photo} onFix={() => setClockFix(true)} />
        <ExifReadout exif={photo.meta} />
        <FaceChips index={reviewIndex} />
        {adjustView.applied && (
          <button className="adjust-chip" onClick={() => setAdjustOpen(true)} title={te.adjust.chipTitle}>
            {adjustView.own
              ? te.adjust.chipOwn
              : te.adjust.chip(categoryList.find((c) => c.id === adjustView.viewCat)?.name ?? "")}
          </button>
        )}
        <LabelChips index={reviewIndex} onAdd={() => setPicker(true)} />
        <span className="review-meta__right">
          <QualityReadout preview={preview} hasJpg={hasJpg} />
          <span className="review-chips">
            <span className={`fc-chip ${hasJpg ? "" : "is-off"}`}>JPG</span>
            <span className={`fc-chip ${hasArw ? "fc-chip--raw" : "is-off"}`}>ARW</span>
          </span>
        </span>
      </div>

      <div className="review-bar">
        <label
          className={`review-toggle ${hasArw ? "" : "is-disabled"}`}
          title={hasArw ? tx.arwTitle : tx.noArwTitle}
        >
          <input
            type="checkbox"
            checked={hasArw ? includeArw : false}
            disabled={!hasArw}
            onChange={(e) => {
              setIncludeArw(e.currentTarget.checked);
              e.currentTarget.blur();
            }}
          />
          <span>+ ARW</span>
        </label>

        <RenameField
          value={newName}
          onChange={setNewName}
          suggestions={nameSuggestions}
          onAccept={accept}
          placeholder={tx.renamePlaceholder(photo.baseName)}
          inputRef={renameRef}
        />
        {showCarried && (
          <button
            className="review-carried"
            onClick={dropCarried}
            title={tx.carriedTitle}
          >
            {tx.carried} <Icon name="close" />
          </button>
        )}

        {!selecting && copyStatus && (
          <span className="review-copied">
            {copyStatus === "copied" ? tx.copied : tx.copying}
          </span>
        )}
        {!selecting && earlierStatus === "rejected" && (
          <>
            <span className="review-copied">{tx.rejectedEarlier}</span>
            <button
              className="fc-btn review-btn"
              onClick={() => restorePhotos([reviewIndex], null)}
              title={tx.restoreTitle}
            >
              {tx.restore}
            </button>
            <button className="fc-btn fc-btn--keep review-btn" onClick={accept} title={tx.keepTitle}>
              {tx.keep} →
            </button>
          </>
        )}
        {!selecting && earlierStatus === "copied" && <span className="review-copied">{tx.copiedEarlier}</span>}
        {!selecting && earlierStatus === "noRaw" && (
          <>
            <span className="review-copied">{tx.copiedNoRaw}</span>
            <button
              className={`fc-btn review-btn ${existing?.kind === "accept" ? "fc-btn--keep" : ""}`}
              onClick={() => toggleAddRaw([reviewIndex])}
              title={tx.addRawTitle}
            >
              {existing?.kind === "accept" ? (
                <>
                  {tx.rawQueued} <Icon name="check" />
                </>
              ) : (
                tx.addRaw
              )}
            </button>
          </>
        )}
        {!selecting && !copyStatus && !earlierStatus && (
          <>
            <button
              className="fc-btn fc-btn--reject review-btn"
              onClick={reject}
              title={navArrows ? tx.rejectTitle : tx.rejectTitleArrows}
            >
              ← {t.common.reject}
            </button>
            <button
              className="fc-btn fc-btn--keep review-btn"
              onClick={accept}
              title={navArrows ? tx.acceptTitle : tx.acceptTitleArrows}
            >
              {t.common.accept} →
            </button>
          </>
        )}
      </div>

      <KeyLegend bindings={keymap} />
      {picker && <CategoryPicker indices={[reviewIndex]} onClose={() => setPicker(false)} />}
      {clockFix && <ClockFix photo={photo} onClose={() => setClockFix(false)} />}
    </div>
  );
}

function ReviewComplete() {
  const {
    photos,
    videos,
    destDir,
    decisions,
    videoDecisions,
    reviewPrev,
    copyStage,
    copyProgress,
    pendingCopies,
    finish,
    cancelCopy,
    cancelling,
    showGrid,
    reviewTotal,
    photoNumber,
    undo,
  } = useAppState();
  const t = useT();
  const lbl = t.review.keys;
  const tx = t.review.done;
  const idle = copyStage !== "copying";
  const keymap: Binding[] = [
    {
      keys: ["Enter"],
      run: () => (idle ? void finish() : false),
      hint: idle ? { label: pendingCopies === 0 ? lbl.finish : lbl.copy } : undefined,
    },
    { keys: ["U", "Backspace", "Mod+Z"], run: () => void undo("photos"), hint: { label: lbl.undo, keys: ["U"] } },
    { keys: ["[", "ArrowLeft"], run: reviewPrev, hint: { label: lbl.lastPhoto, keys: ["["] } },
    { keys: ["G"], run: () => (photos.length ? showGrid() : false), hint: { label: lbl.grid } },
  ];
  useKeymap(keymap);

  const inReview = decisions.filter((_, i) => photoNumber(i) > 0);
  const accepted = inReview.filter((d) => d?.kind === "accept").length;
  const rejected = inReview.filter((d) => d?.kind === "reject").length;
  const withArw = inReview.filter((d) => d?.kind === "accept" && d.includeArw).length;
  const renamed = inReview.filter((d) => d?.kind === "accept" && d.newName).length;
  const videosAccepted = videoDecisions.filter((d) => d?.kind === "accept").length;
  const hasVideos = videos.length > 0;

  return (
    <div className="review review--done">
      <h2>{tx.title}</h2>
      <p className="review-done-sub">{tx.reviewed(reviewTotal)}</p>

      <div className="scan-stats">
        <Stat label={tx.accepted} value={accepted} />
        <Stat label={tx.rejected} value={rejected} />
        <Stat label={tx.withArw} value={withArw} />
        <Stat label={tx.renamed} value={renamed} />
      </div>

      {copyStage !== "copying" && (
        <>
          <p className="review-note">
            {tx.noteBefore} <code>{destDir}</code> {tx.noteAfter}
          </p>
          <div className="review-done-actions">
            <button className="fc-btn" onClick={reviewPrev}>
              ← {tx.backToLast}
            </button>
            <button className="fc-btn" onClick={showGrid} disabled={photos.length === 0}>
              <Icon name="grid" /> {tx.lookOver}
            </button>
            <button
              className="fc-btn fc-btn--primary"
              onClick={() => void finish()}
              title={pendingCopies === 0 ? tx.finishTitle : tx.copyTitle}
            >
              {pendingCopies === 0 ? tx.finish : tx.copyN(pendingCopies)} →
            </button>
          </div>
          {hasVideos && videosAccepted > 0 && (
            <p className="review-note">{tx.videos(videosAccepted)}</p>
          )}
        </>
      )}

      {copyStage === "copying" && (
        <JobProgress
          label={tx.copyingJob}
          done={copyProgress?.done ?? 0}
          total={copyProgress?.total ?? pendingCopies}
          bytesDone={copyProgress?.bytesDone}
          bytesTotal={copyProgress?.bytesTotal}
          current={copyProgress?.current}
          onCancel={cancelCopy}
          cancelling={cancelling}
        />
      )}
      <KeyLegend bindings={keymap} />
    </div>
  );
}

/** Compact exposure readout from the preview's clipping stats. Sharpness is
 * judged by eye via focus peaking, so no blur label here. */
function QualityReadout({ preview, hasJpg }: { preview?: PreviewInfo; hasJpg: boolean }) {
  const t = useT();
  const tx = t.review.quality;
  if (!hasJpg) return null;
  if (!preview) {
    return <span className="review-quality review-quality--wait">{tx.analyzing}</span>;
  }
  const label = exposureLabel(preview);
  const tone = label === "ok" ? "good" : "warn";
  return (
    <span className="review-quality">
      <span
        className={`review-metric review-metric--${tone}`}
        title={tx.clippedTitle(preview.overPct, preview.underPct)}
      >
        {tx[label]}
      </span>
    </span>
  );
}

/**
 * Rename input with IDE-style autocomplete over previously used names.
 * ↑/↓ move the highlight, Tab or Enter accepts the highlighted suggestion, a
 * second Enter (dropdown closed) accepts the photo. Escape closes the list, then
 * blurs. Suggestions are prefix matches of what's typed.
 */
export function RenameField({
  value,
  onChange,
  suggestions,
  onAccept,
  placeholder,
  inputRef: givenRef,
}: {
  value: string;
  onChange: (v: string) => void;
  suggestions: string[];
  onAccept: () => void;
  placeholder: string;
  /** For focusing the field from a shortcut (N). */
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const ownRef = useRef<HTMLInputElement>(null);
  const inputRef = givenRef ?? ownRef;

  const matches = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return [];
    return suggestions
      .filter((s) => s.toLowerCase().startsWith(q) && s.toLowerCase() !== q)
      .slice(0, 6);
  }, [value, suggestions]);

  const showList = open && matches.length > 0;
  // Characters a file name can't hold are replaced on save; say so up front.
  const typed = value.trim();
  const savedAs = sanitizeName(value);
  const showSavedAs = !!typed && savedAs !== typed;

  function choose(name: string) {
    onChange(name);
    setOpen(false);
    setHighlight(-1);
    inputRef.current?.focus();
  }

  function onKeyDown(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (showList) {
      switch (e.key) {
        case "ArrowDown":
          e.preventDefault();
          setHighlight((h) => (h + 1) % matches.length);
          return;
        case "ArrowUp":
          e.preventDefault();
          setHighlight((h) => (h <= 0 ? matches.length - 1 : h - 1));
          return;
        case "Tab":
          if (highlight >= 0) {
            e.preventDefault();
            choose(matches[highlight]);
          }
          return;
        case "Enter":
          if (highlight >= 0) {
            e.preventDefault();
            choose(matches[highlight]);
            return;
          }
          break; // no highlight → fall through to accept the photo
        case "Escape":
          e.preventDefault();
          setOpen(false);
          setHighlight(-1);
          return;
      }
    }
    if (e.key === "Enter") {
      e.preventDefault();
      e.currentTarget.blur();
      onAccept();
    } else if (e.key === "Escape") {
      e.currentTarget.blur();
    }
  }

  return (
    <div className="review-rename">
      <input
        ref={inputRef}
        className="fc-input review-rename__input"
        type="text"
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={showList}
        aria-autocomplete="list"
        onChange={(e) => {
          onChange(e.currentTarget.value);
          setOpen(true);
          setHighlight(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {showSavedAs && (
        <span className="review-rename__hint" aria-live="polite">
          {savedAs ? t.review.rename.savedAs(savedAs) : t.review.rename.unusable}
        </span>
      )}
      {showList && (
        <ul className="review-suggest" role="listbox">
          {matches.map((name, i) => (
            <li
              key={name}
              role="option"
              aria-selected={i === highlight}
              className={`review-suggest__item ${i === highlight ? "is-active" : ""}`}
              // Mouse-down (not click) so it fires before the input's blur.
              onMouseDown={(e) => {
                e.preventDefault();
                choose(name);
              }}
              onMouseEnter={() => setHighlight(i)}
            >
              {name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** How many frames each side of the current one the filmstrip shows. */
const STRIP_RADIUS = 3;

/** Filmstrip of nearby frames (previous and next). In single mode, click any to
 * jump to it without a decision (scrub a burst). In select mode, click to pick
 * frames for comparison. In select mode the window widens so more frames of a
 * burst are reachable. */
function Filmstrip() {
  const { photos, reviewIndex, reviewMode, compareSet, goToReview, toggleComparePick, photoNumber } =
    useAppState();
  const t = useT();
  const selecting = reviewMode === "select";

  // Current frame in the middle, three each side.
  const start = Math.max(0, reviewIndex - STRIP_RADIUS);
  const end = Math.min(photos.length - 1, reviewIndex + STRIP_RADIUS);
  const items: number[] = [];
  for (let i = start; i <= end; i++) {
    // Photos from earlier sessions stay in their grid filters.
    if (photos[i]?.jpgPath && (photoNumber(i) > 0 || i === reviewIndex)) items.push(i);
  }
  if (items.length <= 1) return null;

  return (
    <div
      className={`review-strip ${selecting ? "is-selecting" : ""}`}
      role="list"
      aria-label={t.review.single.nearby}
    >
      {items.map((i) => (
        <Thumb
          key={i}
          index={i}
          current={i === reviewIndex}
          picked={selecting && compareSet.includes(i)}
          onPick={() =>
            selecting ? toggleComparePick(i) : i !== reviewIndex && goToReview(i)
          }
        />
      ))}
    </div>
  );
}

function Thumb({
  index,
  current,
  picked,
  onPick,
}: {
  index: number;
  current: boolean;
  picked: boolean;
  onPick: () => void;
}) {
  const { photos, decisions } = useAppState();
  const photo = photos[index];
  const preview = usePreview(photo?.hash);
  const url = preview ? assetUrl(preview.thumb) : null;
  const btnRef = useRef<HTMLButtonElement>(null);

  // Keep the current frame scrolled into view as the window slides.
  useEffect(() => {
    if (current) btnRef.current?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [current]);

  const d = decisions[index];
  const tone =
    d?.kind === "accept" ? "is-accept" : d?.kind === "reject" ? "is-reject" : "";

  return (
    <button
      ref={btnRef}
      className={`review-thumb ${tone} ${current ? "is-current" : ""} ${
        picked ? "is-picked" : ""
      }`}
      role="listitem"
      aria-pressed={picked}
      onClick={onPick}
      title={`#${index + 1} ${photo?.baseName ?? ""}`}
    >
      {url ? (
        <img
          src={url}
          alt={photo?.baseName ?? ""}
          draggable={false}
          onError={() => previewMissing(photo?.hash, photo?.jpgPath)}
        />
      ) : (
        <span className="review-thumb__ph" />
      )}
      <span className="review-thumb__no">{index + 1}</span>
      {picked && <span className="review-thumb__pick"><Icon name="check" /></span>}
    </button>
  );
}

/** Shooting parameters strip: aperture · shutter · ISO · focal length · lens. */
function ExifReadout({ exif }: { exif?: MediaMeta | null }) {
  if (!exif) return null;
  const items: string[] = [];
  if (exif.aperture) items.push(exif.aperture);
  if (exif.shutter) items.push(exif.shutter);
  if (exif.iso) items.push(`ISO ${exif.iso}`);
  if (exif.focalLength) items.push(exif.focalLength);
  if (items.length === 0 && !exif.lens) return null;

  return (
    <div className="review-exif">
      {items.map((t, i) => (
        <span key={i} className="review-exif__item">
          {t}
        </span>
      ))}
      {exif.lens && (
        <span className="review-exif__lens" title={exif.lens}>
          {exif.lens}
        </span>
      )}
    </div>
  );
}

/** Side-by-side compare grid. Each cell is a full mini-inspector (zoom/pan/
 * peaking) with its own ARW toggle, rename and accept/reject. Decisions apply to
 * that specific frame and don't advance the main review. */
function CompareView() {
  const {
    photos,
    compareSet,
    cancelCompare,
    finishCompare,
    undo,
    decideMany,
    toggleLabelKey,
    resetLabels,
    groupSuggested,
    acceptGroup,
    dismissGroup,
  } = useAppState();
  const t = useT();
  const te = t.event;
  const [picker, setPicker] = useState(false);
  const lbl = t.review.keys;
  const tx = t.review.compare;
  const indices = [...compareSet].sort((a, b) => a - b);
  const { settings, updateView } = useSettings();
  const sync = settings.view.compareSync;
  // The frame the keys act on: 1-4 or Tab picks it, a click too.
  const [active, setActive] = useState(0);
  const cells = useRef<(CellHandle | null)[]>([]);
  const cell = () => cells.current[active];
  const n = indices.length;

  const keymap: Binding[] = [
    {
      keys: ["1", "2", "3", "4"],
      run: (e) => {
        const k = Number(e.key) - 1;
        if (k >= n) return false;
        setActive(k);
      },
      hint: { label: lbl.frame, keys: ["1", "2", "3", "4"].slice(0, n) },
    },
    { keys: ["A"], run: () => cell()?.accept(), hint: { label: lbl.accept } },
    { keys: ["X", "Delete"], run: () => cell()?.reject(), hint: { label: lbl.reject, keys: ["X"] } },
    { keys: ["R"], run: () => cell()?.toggleArw(), hint: { label: "ARW" } },
    {
      keys: SHIFT_DIGITS,
      run: (e) => toggleLabelKey([indices[active]], digitOf(e) ?? 0),
      hint: { label: te.keys.categories, keys: ["Shift+1-9"] },
    },
    { keys: ["Enter"], run: finishCompare, hint: { label: lbl.done } },
    { keys: ["Escape"], run: cancelCompare, hint: { label: lbl.back } },
    {
      keys: ["Tab"],
      run: (e) => setActive((a) => (a + (e.shiftKey ? n - 1 : 1)) % n),
      hint: { label: lbl.nextFrame, more: true },
    },
    { keys: ["N"], run: () => cell()?.rename(), hint: { label: lbl.rename, more: true } },
    { keys: ["0"], run: () => decideMany([indices[active]], null), hint: { label: lbl.clear, more: true } },
    { keys: ["Shift+0"], run: () => resetLabels([indices[active]]), hint: { label: te.keys.resetAuto, more: true } },
    { keys: ["K"], run: () => setPicker(true), hint: { label: te.keys.pick, more: true } },
    {
      keys: ["O"],
      run: () => void openInEditor([photos[indices[active]]?.hash], t.review.editor),
      hint: { label: t.review.editor.key, more: true },
    },
    {
      keys: ["Y"],
      run: (e) =>
        groupSuggested[indices[active]] ? (e.shiftKey ? dismissGroup : acceptGroup)([indices[active]]) : false,
      hint: { label: te.faces.keyAccept, more: true },
    },
    { keys: ["U", "Backspace", "Mod+Z"], run: () => void undo("photos"), hint: { label: lbl.undo, keys: ["U"], more: true } },
    { keys: ["S"], run: () => updateView({ compareSync: !sync }), hint: { label: lbl.syncZoom, more: true } },
    { keys: ["P"], run: () => cell()?.viewer()?.togglePeaking(), hint: { label: lbl.peaking, more: true } },
    { keys: ["J"], run: () => cell()?.viewer()?.toggleClipping(), hint: { label: lbl.clipping, more: true } },
    { keys: ["F"], run: () => cell()?.viewer()?.fit(), hint: { label: lbl.fit, more: true } },
    {
      keys: ["+", "="],
      run: () => cell()?.viewer()?.zoomIn(),
      repeat: true,
      hint: { label: lbl.zoom, keys: ["+", "-"], more: true },
    },
    { keys: ["-", "_"], run: () => cell()?.viewer()?.zoomOut(), repeat: true },
  ];
  useKeymap(keymap);

  return (
    <div className="review compare">
      <header className="compare-top">
        <button className="fc-btn" onClick={cancelCompare} title={tx.backTitle}>
          ← {tx.back}
        </button>
        <span className="compare-title">{tx.title(indices.length)}</span>
        <label className="review-toggle" title={tx.syncZoomTitle}>
          <input
            type="checkbox"
            checked={sync}
            onChange={(e) => updateView({ compareSync: e.currentTarget.checked })}
          />
          <span>{tx.syncZoom}</span>
        </label>
        <button className="fc-btn fc-btn--primary" onClick={finishCompare} title={tx.doneTitle}>
          {t.common.done} →
        </button>
      </header>

      <div className="compare-grid" data-count={indices.length}>
        {indices.map((i, k) => (
          <CompareCell
            key={i}
            index={i}
            number={k + 1}
            sync={sync}
            active={k === active}
            onActivate={() => setActive(k)}
            onPick={() => {
              setActive(k);
              setPicker(true);
            }}
            handle={(h) => {
              cells.current[k] = h;
            }}
          />
        ))}
      </div>
      <KeyLegend bindings={keymap} />
      {picker && <CategoryPicker indices={[indices[active]]} onClose={() => setPicker(false)} />}
    </div>
  );
}

/** What the compare keys do to one frame. */
interface CellHandle {
  accept: () => void;
  reject: () => void;
  toggleArw: () => void;
  rename: () => void;
  viewer: () => PhotoViewerHandle | null;
}

function CompareCell({
  index,
  number,
  sync,
  active,
  onActivate,
  onPick,
  handle,
}: {
  index: number;
  number: number;
  sync: boolean;
  active: boolean;
  onActivate: () => void;
  /** Open the list of every category for this frame. */
  onPick: () => void;
  handle: Ref<CellHandle>;
}) {
  const { photos, decisions, nameSuggestions, decideAt, draftFor } = useAppState();
  const t = useT();
  const photo = photos[index];
  const hasArw = !!photo?.arwPath;
  const hasJpg = !!photo?.jpgPath;
  const existing = decisions[index];
  const { settings } = useSettings();
  const [initial] = useState(() => attrsFor(existing, draftFor(photo?.hash), hasArw, settings.defaultArw));

  const [includeArw, setIncludeArw] = useState(initial.includeArw);
  const [newName, setNewName] = useState(initial.newName);
  const preview = usePreview(photo?.hash);
  const previewError = usePreviewError(photo?.hash);
  const viewerRef = useRef<PhotoViewerHandle>(null);
  const renameRef = useRef<HTMLInputElement>(null);

  // Undo changed this frame's decision: show its name and ARW choice again.
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const a = attrsFor(existing, draftFor(photo?.hash), hasArw, settings.defaultArw);
    setIncludeArw(a.includeArw);
    setNewName(a.newName);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing]);

  useEffect(() => {
    if (photo?.hash && photo.jpgPath) {
      void requestPreviews([{ hash: photo.hash, path: photo.jpgPath }]);
    }
  }, [photo?.hash, photo?.jpgPath]);

  const decision = decisions[index];
  function accept() {
    releaseButtonFocus();
    decideAt(index, "accept", { includeArw, newName });
  }
  function reject() {
    releaseButtonFocus();
    decideAt(index, "reject", { includeArw, newName });
  }
  useImperativeHandle(handle, () => ({
    accept,
    reject,
    toggleArw: () => hasArw && setIncludeArw((v) => !v),
    rename: () => renameRef.current?.focus(),
    viewer: () => viewerRef.current,
  }));

  return (
    <div
      className={`compare-cell ${decision ? `is-${decision.kind}` : ""} ${active ? "is-active" : ""}`}
      onPointerDown={onActivate}
    >
      <div className="compare-cell__stage">
        {hasJpg ? (
          previewError ? (
            <PreviewFailed photo={photo} />
          ) : (
            <PhotoViewer
              ref={viewerRef}
              previewSrc={preview && assetUrl(preview.preview)}
              thumbSrc={preview && assetUrl(preview.thumb)}
              originalSrc={photo.jpgPath && assetUrl(photo.jpgPath)}
              onPreviewFailed={() => previewMissing(photo.hash, photo.jpgPath)}
              width={preview?.width}
              height={preview?.height}
              orientation={photo.meta?.orientation}
              label={photo.baseName}
              syncGroup={sync ? "compare" : undefined}
            />
          )
        ) : (
          <div className="review-noimg">{t.review.single.arwOnly}</div>
        )}
      </div>

      <div className="compare-cell__bar">
        <span className="compare-cell__name">
          <kbd className="compare-cell__key">{number}</kbd> {photo?.baseName}
          {decision && (
            <em className={`compare-badge is-${decision.kind}`}>
              {decision.kind === "accept" ? t.review.compare.accepted : t.review.compare.rejected}
            </em>
          )}
        </span>
        <ExifReadout exif={photo.meta} />
      </div>
      <div className="compare-cell__labels">
        <FaceChips index={index} />
        <LabelChips index={index} onAdd={onPick} />
      </div>

      <div className="compare-cell__controls">
        <label className={`review-toggle ${hasArw ? "" : "is-disabled"}`}>
          <input
            type="checkbox"
            checked={hasArw ? includeArw : false}
            disabled={!hasArw}
            onChange={(e) => {
              setIncludeArw(e.currentTarget.checked);
              e.currentTarget.blur();
            }}
          />
          <span>ARW</span>
        </label>
        <RenameField
          value={newName}
          onChange={setNewName}
          suggestions={nameSuggestions}
          onAccept={accept}
          placeholder={t.review.compare.renamePlaceholder(photo?.baseName ?? "")}
          inputRef={renameRef}
        />
      </div>

      <div className="compare-cell__actions">
        <button className="fc-btn fc-btn--reject" onClick={reject}>
          {t.common.reject}
        </button>
        <button className="fc-btn fc-btn--keep" onClick={accept}>
          {t.common.accept}
        </button>
      </div>
    </div>
  );
}

/** The preview couldn't be generated (unreadable or odd JPG): say so, offer a retry. */
function PreviewFailed({ photo }: { photo: Photo }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  async function retry() {
    if (!photo.hash || !photo.jpgPath) return;
    setBusy(true);
    await retryPreview({ hash: photo.hash, path: photo.jpgPath });
    setBusy(false);
  }
  return (
    <div className="review-noimg">
      {t.review.single.previewFailed}
      <br />
      <button className="fc-btn" onClick={retry} disabled={busy}>
        {busy ? t.review.single.retrying : t.review.single.retry}
      </button>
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
