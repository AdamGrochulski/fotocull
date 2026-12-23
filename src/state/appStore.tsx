import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { load, type Store } from "@tauri-apps/plugin-store";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { askFirst } from "../lib/ask";
import { checkFolders } from "../lib/fs";
import { scanSource, onScanProgress, type ScanProgress } from "../lib/scan";
import { renamedTargets } from "../lib/manifest";
import { indexMedia, onIndexProgress, type IndexProgress, type IndexResult } from "../lib/index";
import {
  copyMedia,
  emptyReport,
  mergeReports,
  onCopyProgress,
  type CopyJob,
  type VideoJob,
  type CopyProgress,
  type CopyReport,
} from "../lib/copy";
import { cancelJob, cancellableWait, cancelWhile, isCancelled, newJobId } from "../lib/jobs";
import { sanitizeName } from "../lib/names";
import { warmPreviews } from "../lib/previews";
import { withRecent } from "../lib/settingsStore";
import { newCardSession, type CardSession } from "./cardSession";
import { folderChoice, NO_FOLDERS, scanFolders, type Folders } from "./folderChoice";
import { mayQuit, mayScan, saveAll, savedWithin } from "./leaving";
import { progressSaver, withUnsaved, type Progress } from "./saving";
import { useSettings } from "./settings";
import { saveWith } from "./saveNow";
import { countFaces, faceCount, stopCountingFaces, subscribeFaces } from "./faces";
import { clampAdjust, normalizeAdjust, type Adjust } from "../lib/adjust";
import { GROUP_ID, suggestsGroup } from "../lib/faces";
import { useT } from "../i18n";
import {
  sessionOpen,
  type LegacyRecord,
  type StoredDecision,
} from "../lib/session";
import {
  eventOpen,
  patched,
  type Category,
  type Clock,
  type EventDelta,
  type EventInfo,
  type LabelOverrides,
} from "../lib/event";
import {
  addCategories,
  autoCategory,
  correctedMs,
  effectiveLabels,
  lectureSlots,
  missingBuiltins,
  newCategoryId,
  orderCategories,
  resetAutoPatch,
  togglePatch,
  withBuiltins,
  type Label,
  type OrderedCategory,
} from "../lib/labels";
import { agendaDay, templateCategories, unusedFromOthers, type TemplateId } from "../lib/templates";
import { en as eventEn, pl as eventPl } from "../i18n/sections/event";
import type { FolderRole } from "../types/fs";
import { identityPath, type Photo } from "../types/photo";
import type { Video } from "../types/video";
import type { Decision, DecisionKind } from "../types/review";
import {
  applyChanges,
  attrsFor,
  canRevert,
  pushUndo,
  revert,
  type Attrs,
  type Change,
  type DecisionState,
  type EarlierStatus,
  type LabelPatch,
  type UndoEntry,
} from "./decisions";
import { rawForAllChange } from "./rawForAll";

const KEY_SOURCE = "sourceDir";
const KEY_DEST = "destDir";

/** Where versions before 1.4 kept review progress, keyed by destination path.
 * Read once per destination to import it; sessions now live in the destination. */
const LEGACY_SESSIONS_FILE = "sessions.json";
/** Decisions are written to the destination this long after the last change. */
const SAVE_DELAY_MS = 300;
/** Whatever waits for a save, or for a copy to stop, gives up after this. */
const WAIT_MS = 3000;

/** Application phase. */
export type Phase = "setup" | "scanning" | "scanned" | "review" | "summary";

/** Sub-mode within the review phase. */
export type ReviewMode = "single" | "grid" | "select" | "compare";

/** Which media the review screen is showing. */
export type MediaTab = "photos" | "videos";

/** A copied item, or one being copied right now. */
export type CopyStatus = "copying" | "copied";

export type { EarlierStatus } from "./decisions";

/** Max photos side by side in compare (current + 3 more). */
export const COMPARE_MAX = 4;

interface AppState {
  /** The folders picked for the next scan. */
  folders: Folders;
  /** The destination of the running review. A folder picked later counts only
   * from the next scan. */
  destDir: string | null;
  /** The source of the last scan. */
  sourceDir: string | null;
  /** Scans begun so far: tells one from the next. */
  scanCount: number;
  /** What the Card step knows about cards; it changes this in place. */
  cardSession: CardSession;
  /** The remembered folders are being loaded. */
  loading: boolean;
  /** Use a folder for the next scan. A card (`isCard`) is found
   * again by itself, so it isn't remembered as the last or a recent folder. */
  chooseFolder: (role: FolderRole, path: string, isCard?: boolean) => Promise<void>;
  /** Both folders selected and checked, and no scan about to start. */
  canProceed: boolean;

  // --- scan (Stage 2) + manifest filtering (Stage 3) ---
  phase: Phase;
  photos: Photo[];
  /** Video clips found on the source (standalone MP4s). */
  videos: Video[];
  scanProgress: ScanProgress | null;
  scanError: string | null;
  /** Which sub-stage of "scanning" is active: file walk, then indexing (hash + EXIF). */
  scanStage: "scan" | "index" | null;
  indexProgress: IndexProgress | null;
  /** Files and folders that couldn't be read; left out of the review. */
  unreadable: { path: string; error: string }[];
  /** Every readable photo of the last scan, including ones already handled:
   * the shoot report describes the whole shoot, not just what's left. */
  shootPhotos: Photo[];
  /** How many photos were skipped as already copied or rejected earlier. */
  filteredOut: number;
  /** How many videos were skipped as already-copied/rejected. */
  filteredOutVideos: number;
  /** Files found twice on the source (same content): shown and copied once. */
  duplicates: number;
  /** Other computers that work on the same destination (a shared folder). */
  sharedWith: number;
  /** Run a scan of the source folder. */
  startScan: () => Promise<void>;
  /** Stop the running scan or indexing and go back to the folders. */
  cancelScan: () => void;
  /** Go back to the folder selection screen. */
  resetToSetup: () => void;

  // --- review (Stage 4) ---
  /** Index of the photo currently under review. */
  reviewIndex: number;
  /** Per-photo decisions, aligned to `photos` by index (undefined = not yet decided). */
  decisions: (Decision | undefined)[];
  /** Rename autocomplete pool for the current destination (sorted, deduped). */
  nameSuggestions: string[];
  /** Enter the review at the first photo or clip without a decision, or go to
   * Done when there is none. */
  startReview: () => void;
  /** The review as it was left (or `startReview` the first time), optionally
   * at a given photo. */
  showChoose: (index?: number) => void;
  /** Done: what is kept, what is left and the copy. Reachable at any time. */
  showDone: () => void;
  /** Done was opened by the last decision, not on purpose. */
  doneByDecision: boolean;
  /** Photos and clips without a decision, and kept; null before the review. */
  tally: { left: number; kept: number } | null;
  /** Record a decision for the current photo and advance to the next. */
  decideCurrent: (kind: DecisionKind, opts: { includeArw: boolean; newName: string }) => void;
  /** Record a decision for a specific photo without advancing (compare mode). */
  decideAt: (
    index: number,
    kind: DecisionKind,
    opts: { includeArw: boolean; newName: string },
  ) => void;
  /** Keep the current photo, reject the other `frames` of its burst whatever
   * they were, and go to the photo after them. One undo step. */
  keepOnlyCurrent: (frames: number[], opts: { includeArw: boolean; newName: string }) => void;
  /** Change the name and ARW choice of a decided photo or clip; its verdict stays. */
  changeAttrs: (media: MediaTab, index: number, attrs: Attrs) => void;
  /** Whether there is a photo to move to, forward (1) or back (-1). */
  canMove: (step: 1 | -1) => boolean;
  /** Step back to the previous photo without deciding. */
  reviewPrev: () => void;
  /** Next photo without deciding (arrows in "navigate" mode). */
  reviewNext: () => void;
  /** Jump to a specific photo index (from the filmstrip). */
  goToReview: (index: number) => void;
  /** Back to the card: the result of the scan. */
  backToResult: () => void;

  // --- video review (parallel "Videos" tab) ---
  /** Which media tab is active in the review phase. */
  mediaTab: MediaTab;
  /** Switch between the Photos and Videos tabs. */
  setMediaTab: (tab: MediaTab) => void;
  /** Index of the clip currently under review. */
  videoIndex: number;
  /** Per-clip decisions, aligned to `videos` by index. */
  videoDecisions: (Decision | undefined)[];
  /** Record a decision for the current clip and advance. */
  decideVideoCurrent: (kind: DecisionKind, opts: { newName: string }) => void;
  /** Step back to the previous clip. */
  videoPrev: () => void;
  /** Take back the decision of a clip (it stays where it is, and so does its
   * name). */
  clearVideoAt: (index: number) => void;
  /** Jump to a specific clip index. */
  goToVideo: (index: number) => void;

  // --- compare sub-mode ---
  /** Single photo, selecting frames to compare, or the compare grid. */
  reviewMode: ReviewMode;
  /** Photo indices chosen for comparison (includes the anchor). */
  compareSet: number[];
  /** Show the grid of all photos. */
  showGrid: () => void;
  /** Back to the single-photo view, optionally at a given photo. */
  showSingle: (index?: number) => void;
  /** Decide several photos at once (grid selection); `null` clears them. */
  decideMany: (indices: number[], kind: DecisionKind | null) => void;
  /** Open the compare grid for these photos directly (e.g. a burst). */
  compareIndices: (indices: number[]) => void;
  /** Begin picking frames to compare (seeds with the current photo, or with
   * these). */
  startCompareSelect: (seed?: number[]) => void;
  /** Add/remove a frame from the compare selection (capped at COMPARE_MAX). */
  toggleComparePick: (index: number) => void;
  /** Open the compare grid for the current selection. */
  openCompare: () => void;
  /** Leave selection/compare without advancing. */
  cancelCompare: () => void;
  /** Close the compare grid and advance to the next undecided frame. */
  finishCompare: () => void;

  // --- copy ---
  /** "copying" while a copy runs (review stays usable); "done" once finished. */
  copyStage: "idle" | "copying" | "done";
  copyProgress: CopyProgress | null;
  /** Photo copies of this session so far (all runs added up). */
  copyReport: CopyReport | null;
  /** Video copies of this session so far (null if none were copied). */
  videoReport: CopyReport | null;
  /** Per hash: being copied now, or already copied this session. Those
   * items are locked: their decision can't change any more. */
  copyState: Record<string, CopyStatus>;
  /** Accepted items not copied yet (photos + videos). */
  pendingCopies: number;
  /** Copy everything accepted so far in the background; review goes on. */
  copyNow: () => Promise<void>;
  /** Copy everything kept from Done; `copyStage` is "done" at the end, unless
   * the user went back to the review meanwhile. With hashes, only those (the
   * failed ones again). */
  finish: (only?: readonly string[]) => Promise<void>;
  /** Decisions saved (or given up) and no copy running, so the app may restart
   * for an update. */
  mayRestart: () => Promise<boolean>;
  /** Stop the running copy (the item in progress is rolled back). */
  cancelCopy: () => void;
  /** Cancel was clicked and the job hasn't stopped yet. */
  cancelling: boolean;
  /** The last copy was stopped by the user before the end. */
  copyCancelled: boolean;
  /** Photos from earlier sessions, shown only in their grid filters. */
  earlier: Record<string, EarlierStatus>;
  /** Photos in the review, without the earlier ones. */
  reviewTotal: number;
  /** A photo's number among those in the review (0 for earlier ones). */
  photoNumber: (index: number) => number;
  /** Bring photos rejected earlier back into the review (undecided or decided). */
  restorePhotos: (indices: number[], kind: DecisionKind | null) => void;
  /** Queue the ARW of photos copied without it (or unqueue); Copy adds it. */
  toggleAddRaw: (indices: number[]) => void;
  /** Review progress couldn't be saved in the destination (offline, removed). */
  sessionError: string | null;
  /** Try saving review progress again now. */
  retrySave: () => Promise<boolean>;
  /** Undo the last change of photo or clip decisions. Returns the indices
   * put back, or null when there was nothing to undo. */
  undo: (media: MediaTab) => number[] | null;
  /** Undo whichever was last, of photos and clips. */
  undoLast: () => void;
  /** How many changes can be undone, per tab. */
  undoDepth: Record<MediaTab, number>;
  /** Name and ARW choice given to a photo or clip without a decision. A new
   * function whenever one of them changes. */
  draftFor: (hash: string | undefined) => Attrs | undefined;
  /** Give an undecided photo or clip a name and ARW choice (null forgets them). */
  keepDraft: (media: MediaTab, index: number, attrs: Attrs | null) => void;
  /** Turn the ARW on (or off, when all have it) for several photos. Among
   * photos copied without it, it is queued or unqueued. */
  toggleArwMany: (indices: number[]) => void;
  /** The ARW of every kept photo not copied yet. Off takes away only what On
   * gave; photos where it was chosen one by one lose it when there is nothing
   * else to take. */
  rawForAll: (on: boolean) => void;
  /** Give several photos one new name ("" keeps the original names). */
  renameMany: (indices: number[], name: string) => void;

  // --- event: categories and labels ---
  /** The destination's event: its date, categories (built-ins included) and
   * camera clock offsets. */
  event: EventSetup;
  /** The categories in list order; the first nine have keys. */
  categoryList: OrderedCategory[];
  /** Change the event's categories, date, clocks or corrections (saved right
   * away, or after a pause with `soon`). */
  updateEvent: (delta: Omit<EventDelta, "labels">, soon?: boolean) => void;
  /** Pick the kind of event: its categories are added, none removed. */
  pickTemplate: (id: TemplateId) => void;
  /** Delete a category (its labels stay stored but count for nothing). */
  deleteCategory: (id: string) => void;
  /** Put these photos in the category called `name`, made first if there is
   * none (an own one). */
  labelWithName: (indices: number[], name: string) => void;
  /** Labels set or taken off by hand, per photo hash. */
  labels: Record<string, LabelOverrides>;
  /** Each photo's labels (by hand and by time), aligned to `photos`. */
  photoLabels: Label[][];
  /** The category the clock gives each photo, aligned to `photos`. */
  autoLabels: (string | undefined)[];
  /** Put category `id` on the photos, or take it off when all have it. */
  toggleLabel: (indices: number[], id: string) => void;
  /** The same for the category with key 1-9. */
  toggleLabelKey: (indices: number[], key: number) => void;
  /** Give the photos' lecture and break back to the clock. */
  resetLabels: (indices: number[]) => void;
  /** Photos the face count suggests for the group, aligned to `photos`. */
  groupSuggested: boolean[];
  /** Take the suggestion: these photos go in the group. */
  acceptGroup: (indices: number[]) => void;
  /** Turn it down for these photos (remembered, like a label taken off). */
  dismissGroup: (indices: number[]) => void;
}

/** The event's own values, categories, camera clocks and JPG corrections. */
export interface EventSetup {
  info: EventInfo;
  categories: Record<string, Category>;
  clocks: Record<string, Clock>;
  /** Per category id. */
  adjust: Record<string, Adjust>;
  /** A photo's own, per hash. */
  photoAdjust: Record<string, Adjust>;
}

const NO_EVENT: EventSetup = { info: {}, categories: {}, clocks: {}, adjust: {}, photoAdjust: {} };

/** Corrections as read: in range; a category's without empty ones. */
function cleanAdjusts(map: Record<string, unknown> | undefined, keepEmpty = false): Record<string, Adjust> {
  const out: Record<string, Adjust> = {};
  for (const [k, v] of Object.entries(map ?? {})) {
    const a = keepEmpty ? clampAdjust(v) : normalizeAdjust(v);
    if (a) out[k] = a;
  }
  return out;
}

/** The event with changes applied. */
function patchedEvent(cur: EventSetup, delta: EventDelta): EventSetup {
  return {
    info: patched(cur.info as Record<string, unknown>, delta.event) as EventInfo,
    categories: patched(cur.categories, delta.categories),
    clocks: patched(cur.clocks, delta.clocks),
    adjust: patched(cur.adjust, delta.adjust),
    photoAdjust: patched(cur.photoAdjust, delta.photoAdjust),
  };
}

/** Index results keyed by file path. */
function byPath(results: IndexResult[]): Map<string, IndexResult> {
  return new Map(results.map((r) => [r.path, r]));
}

/** Capture time, then name (then folder) for files without an EXIF time. */
function byCaptureTime(a: Photo, b: Photo): number {
  const ta = a.meta?.capturedAt ?? "";
  const tb = b.meta?.capturedAt ?? "";
  if (ta && tb && ta !== tb) return ta < tb ? -1 : 1;
  if (!!ta !== !!tb) return ta ? -1 : 1;
  return (
    a.baseName.localeCompare(b.baseName) || a.sourceDir.localeCompare(b.sourceDir)
  );
}

/**
 * A session map without the accepts the copy finished (or found already
 * copied). Anything decided differently meanwhile, and every reject, stays.
 */
function pruneCopied(
  map: Record<string, StoredDecision>,
  report: CopyReport,
): Record<string, StoredDecision> {
  const next = { ...map };
  for (const h of [...report.copiedHashes, ...report.alreadyCopied]) {
    if (next[h]?.kind === "accept") delete next[h];
  }
  return next;
}

const AppContext = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const { store, settings, update: updateSettings } = useSettings();
  // The close handler is registered once; it reads the latest texts here.
  const t = useT();
  const texts = useRef(t.screens);
  texts.current = t.screens;
  const [legacySessions, setLegacySessions] = useState<Store | null>(null);
  // The review's progress lives in refs, not state: every change
  // builds on the latest value, so decisions made while a copy runs (or several
  // in one event) are never lost to a stale snapshot.
  /** Reviewed hashes for the destination being worked on (accept/reject). */
  const reviewedRef = useRef<Record<string, StoredDecision>>({});
  /** Reviewed video hashes for the destination (accept/reject). */
  const videoReviewedRef = useRef<Record<string, StoredDecision>>({});
  /** Labels set by hand, per photo hash (the latest, for saving). */
  const labelsRef = useRef<Record<string, LabelOverrides>>({});
  const [labels, setLabelsValue] = useState<Record<string, LabelOverrides>>({});
  function setLabels(next: Record<string, LabelOverrides>) {
    labelsRef.current = next;
    setLabelsValue(next);
  }
  /** The event as stored (built-ins are added for showing). */
  const [eventStored, setEventStoredValue] = useState<EventSetup>(NO_EVENT);
  const eventRef = useRef<EventSetup>(NO_EVENT);
  function setEventStored(next: EventSetup) {
    eventRef.current = next;
    setEventStoredValue(next);
  }
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  /** Rename autocomplete pool (manifest history + this destination's sessions). */
  const [nameSuggestions, setNameSuggestions] = useState<string[]>([]);
  const namesRef = useRef<string[]>([]);
  const [saver] = useState(() =>
    progressSaver(
      (): Progress => ({
        photos: reviewedRef.current,
        videos: videoReviewedRef.current,
        names: namesRef.current,
        labels: labelsRef.current,
      }),
      setSessionError,
    ),
  );
  const [folders, setFolders] = useState<Folders>(NO_FOLDERS);
  const [choice] = useState(() => folderChoice(checkFolders, setFolders));
  const [destDir, setDestDir] = useState<string | null>(null);
  const [sourceDir, setSourceDir] = useState<string | null>(null);
  const [scanCount, setScanCount] = useState(0);
  const [cardSession] = useState(newCardSession);
  /** The source picked last, when it is a card. */
  const cardPath = useRef<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [phase, setPhase] = useState<Phase>("setup");
  const [doneByDecision, setDoneByDecision] = useState(false);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [videos, setVideos] = useState<Video[]>([]);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanStage, setScanStage] = useState<"scan" | "index" | null>(null);
  const [indexProgress, setIndexProgress] = useState<IndexProgress | null>(null);
  const [unreadable, setUnreadable] = useState<{ path: string; error: string }[]>([]);
  const [shootPhotos, setShootPhotos] = useState<Photo[]>([]);
  const [filteredOut, setFilteredOut] = useState(0);
  const [filteredOutVideos, setFilteredOutVideos] = useState(0);
  const [duplicates, setDuplicates] = useState(0);
  const [sharedWith, setSharedWith] = useState(0);

  const [reviewIndex, setReviewIndex] = useState(0);
  const [decisions, setDecisions] = useState<(Decision | undefined)[]>([]);
  /** The scan result the decisions were set up for (`photos` of that scan). */
  const [reviewed, setReviewed] = useState<Photo[] | null>(null);
  const [reviewMode, setReviewMode] = useState<ReviewMode>("single");
  const [compareSet, setCompareSet] = useState<number[]>([]);
  /** Where compare returns to: the single view or the grid. */
  const [compareFrom, setCompareFrom] = useState<"single" | "grid">("single");

  const [mediaTab, setMediaTab] = useState<MediaTab>("photos");
  const [videoIndex, setVideoIndex] = useState(0);
  const [videoDecisions, setVideoDecisions] = useState<(Decision | undefined)[]>([]);

  const [copyStage, setCopyStage] = useState<"idle" | "copying" | "done">("idle");
  const [copyProgress, setCopyProgress] = useState<CopyProgress | null>(null);
  const [copyReport, setCopyReport] = useState<CopyReport | null>(null);
  const [videoReport, setVideoReport] = useState<CopyReport | null>(null);
  const [copyCancelled, setCopyCancelled] = useState(false);
  const [copyState, setCopyStateValue] = useState<Record<string, CopyStatus>>({});
  /** Latest copy state for event handlers (locks decisions). */
  const copyStateRef = useRef<Record<string, CopyStatus>>({});
  const copyJob = useRef<string | null>(null);
  /** The running copy was told to stop, maybe before the backend started it. */
  const copyStopped = useRef(false);
  /** Settles when the running copy has ended (cancelled or not). */
  const copyRun = useRef<Promise<void> | null>(null);
  /** Done waits for the running copy to end (Copy was clicked there). */
  const finishAfterCopy = useRef(false);
  // Background copies end long after the click that started them: they read
  // the decisions of that moment, not of the render that started them.
  const decisionsRef = useRef<(Decision | undefined)[]>([]);
  const videoDecisionsRef = useRef<(Decision | undefined)[]>([]);
  function setPhotoDecisions(next: (Decision | undefined)[]) {
    decisionsRef.current = next;
    setDecisions(next);
  }
  function setClipDecisions(next: (Decision | undefined)[]) {
    videoDecisionsRef.current = next;
    setVideoDecisions(next);
  }

  /** Undo history per tab; a new scan starts it afresh. */
  const undoStack = useRef<Record<MediaTab, UndoEntry[]>>({ photos: [], videos: [] });
  const [undoDepth, setUndoDepth] = useState<Record<MediaTab, number>>({ photos: 0, videos: 0 });
  function setUndo(media: MediaTab, stack: UndoEntry[]) {
    undoStack.current = { ...undoStack.current, [media]: stack };
    setUndoDepth({ photos: undoStack.current.photos.length, videos: undoStack.current.videos.length });
  }
  /** Order of the changes across both tabs, which were made in Done, and
   * `rawByAll` before each. */
  const undoNotes = useRef(new WeakMap<UndoEntry, { seq: number; inDone: boolean; byAll: ReadonlySet<string> }>());
  const undoSeq = useRef(0);
  /** Hashes whose ARW comes from the switch in Done, not from a choice. */
  const rawByAll = useRef<ReadonlySet<string>>(new Set());
  /** Per hash: name and ARW choice of photos and clips without a decision. */
  const draftsRef = useRef<Record<string, Attrs>>({});
  const [drafts, setDraftsValue] = useState<Record<string, Attrs>>({});
  function setDrafts(next: Record<string, Attrs>) {
    draftsRef.current = next;
    setDraftsValue(next);
  }

  function updateCopyState(change: (prev: Record<string, CopyStatus>) => Record<string, CopyStatus>) {
    copyStateRef.current = change(copyStateRef.current);
    setCopyStateValue(copyStateRef.current);
  }

  const [earlier, setEarlierValue] = useState<Record<string, EarlierStatus>>({});
  const earlierRef = useRef<Record<string, EarlierStatus>>({});
  function setEarlier(next: Record<string, EarlierStatus>) {
    earlierRef.current = next;
    setEarlierValue(next);
  }

  /** Copying, copied, or from an earlier session: not decided like the rest. */
  function isLocked(hash: string | undefined): boolean {
    return !!hash && (!!copyStateRef.current[hash] || !!earlierRef.current[hash]);
  }

  /** Not shown in single view: copied this session, or from an earlier one. */
  function isHidden(hash: string | undefined): boolean {
    return !!hash && (copyStateRef.current[hash] === "copied" || !!earlierRef.current[hash]);
  }

  /** The backend job running now (scan, index or copy), for Cancel. */
  const activeJob = useRef<string | null>(null);
  /** Set by Cancel, so the scan doesn't start its next step. */
  const scanCancelled = useRef(false);
  /** Ends the scan's wait for the destination. */
  const cancelScanWait = useRef(() => {});
  const [cancelling, setCancelling] = useState(false);
  /** Closing the window is saving or asking right now. */
  const closing = useRef(false);
  /** Starting a scan is saving or asking right now. */
  const starting = useRef(false);
  const [startingNow, setStartingNow] = useState(false);
  /** The scan being started is still wanted: the step that asked is open. */
  const scanWaits = useRef(false);

  function cancelActive() {
    setCancelling(true);
    const id = activeJob.current;
    if (id) void cancelJob(id).catch((err) => console.error("Cancel failed:", err));
  }

  // Startup: load remembered paths and check them (they may be gone).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const sess = await load(LEGACY_SESSIONS_FILE, { autoSave: false });
        if (cancelled) return;
        setLegacySessions(sess);

        // The settings provider renders the app once its store is loaded.
        const savedSource = (await store?.get<string>(KEY_SOURCE)) ?? null;
        const savedDest = (await store?.get<string>(KEY_DEST)) ?? null;

        if (!cancelled) void choice.restore({ source: savedSource, dest: savedDest });
      } catch (err) {
        console.error("Failed to load remembered paths:", err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /** Stop a running copy and save decisions, asking before either would lose
   * something. False: stay. */
  async function mayLeave(lose: { message: string; ok: string; cancel: string }): Promise<boolean> {
    // Asked again (the window closed twice) while the first is at it.
    if (closing.current) return false;
    closing.current = true;
    return mayQuit({
      copying: () => !!copyJob.current,
      askStopCopy: () => {
        const { message, quit, keepCopying } = texts.current.quit;
        return askFirst(message, quit, keepCopying);
      },
      // Stop cleanly so no half-written file stays behind, but don't hang
      // the quit on a slow disk.
      stopCopy: async () => {
        stopCopy();
        await Promise.race([copyRun.current, new Promise((r) => setTimeout(r, WAIT_MS))]);
      },
      save: () => saveAll(flushSession, saver.hasUnsaved, WAIT_MS),
      askLose: () => askFirst(lose.message, lose.ok, lose.cancel),
    }).finally(() => (closing.current = false));
  }

  function mayRestart(): Promise<boolean> {
    const { update, updateAnyway, goBack } = texts.current.unsaved;
    return mayLeave({ message: update, ok: updateAnyway, cancel: goBack });
  }

  // Closing the window mid-copy loses the item in progress (it's rolled back
  // on the next start), so ask first. Decisions not saved yet are saved, and
  // if that fails, losing them is asked about too.
  useEffect(() => {
    const unlisten = getCurrentWindow().onCloseRequested(async (event) => {
      const { quit, quitAnyway, keepOpen } = texts.current.unsaved;
      if (!(await mayLeave({ message: quit, ok: quitAnyway, cancel: keepOpen }))) event.preventDefault();
    });
    return () => {
      void unlisten.then((off) => off());
    };
  }, []);

  /** Use a folder (picked, or one of the recent ones). */
  async function chooseFolder(role: FolderRole, path: string, isCard = false) {
    void choice.choose(role, path);
    if (role === "source") cardPath.current = isCard ? path : null;
    if (isCard) return;
    await store?.set(role === "source" ? KEY_SOURCE : KEY_DEST, path);
  }

  /** Save review progress to the destination soon: a burst of decisions is
   * one write. */
  function saveSession() {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void flushSession(), SAVE_DELAY_MS);
  }

  /** Save what changed since the last save to this computer's files in the
   * destination; false when that failed. */
  function flushSession(): Promise<boolean> {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    return saver.save();
  }

  function setNames(names: string[]) {
    namesRef.current = names;
    setNameSuggestions(names);
  }

  // For an error that takes the store down with it.
  useEffect(() => saveWith(() => flushSession()), []);
  // Going away, save at once instead of leaving the timer behind.
  useEffect(() => () => void (saveTimer.current && flushSession()), []);

  /** Offer an accepted rename target in autocomplete from now on. */
  function rememberName(kind: DecisionKind, name: string) {
    if (kind !== "accept" || !name || namesRef.current.includes(name)) return;
    setNames([...namesRef.current, name].sort((a, b) => a.localeCompare(b)));
  }

  function cancelScan() {
    scanCancelled.current = true;
    cancelScanWait.current();
    cancelActive();
  }

  /** Back to the folders after the user stopped the scan. */
  function scanStopped() {
    setScanError(null);
    setPhase("setup");
  }

  /** Start a scan, unless it would lose decisions the person would rather keep,
   * or they went to another step while it waited. Never during a copy. */
  async function startScan() {
    const picked = choice.ready();
    if (starting.current || copyJob.current || !picked) return;
    starting.current = true;
    scanWaits.current = true;
    setStartingNow(true);
    try {
      const { scan, scanAnyway, goBack } = texts.current.unsaved;
      const go = await mayScan({
        sameDest: saver.dest() === picked.dest,
        save: () => saveAll(flushSession, saver.hasUnsaved, WAIT_MS),
        askLose: async () => scanWaits.current && askFirst(scan, scanAnyway, goBack),
      });
      // Other folders picked meanwhile: this scan is no longer wanted.
      const still = choice.ready();
      if (still?.source !== picked.source || still.dest !== picked.dest) return;
      if (!go || !scanWaits.current) {
        // The last review stays open, and so does its destination.
        const open = saver.dest();
        if (phase !== "setup" && open && open !== picked.dest) void chooseFolder("dest", open);
        return;
      }
    } finally {
      starting.current = false;
      scanWaits.current = false;
      setStartingNow(false);
    }
    await runScan(picked.source, picked.dest);
  }

  /** Scan `sourceDir` and open the review of `destDir`; until then the last
   * review stays the open one. */
  async function runScan(sourceDir: string, destDir: string) {
    // Folders count as recent once they are used, not when picked by mistake.
    updateSettings({
      ...(sourceDir !== cardPath.current && { recentSources: withRecent(settings.recentSources, sourceDir) }),
      recentDests: withRecent(settings.recentDests, destDir),
    });
    scanCancelled.current = false;
    const { wait, cancel } = cancellableWait();
    cancelScanWait.current = cancel;
    setCancelling(false);
    setPhase("scanning");
    setSourceDir(sourceDir);
    setScanCount((n) => n + 1);
    setScanError(null);
    setScanProgress(null);
    setIndexProgress(null);
    setUnreadable([]);
    setShootPhotos([]);
    setFilteredOut(0);
    setFilteredOutVideos(0);
    setDuplicates(0);
    setPhotos([]);
    // A new scan is a new session: nothing copied yet in it.
    updateCopyState(() => ({}));
    setEarlier({});
    setUndo("photos", []);
    setUndo("videos", []);
    setDrafts({});
    rawByAll.current = new Set();
    setCopyStage("idle");
    setCopyProgress(null);
    setCopyReport(null);
    setVideoReport(null);
    setCopyCancelled(false);
    finishAfterCopy.current = false;
    setVideos([]);

    // Step 1: recursive scan and pairing (photos + video clips).
    setScanStage("scan");
    const unlistenScan = await onScanProgress(setScanProgress);
    let found: Photo[];
    let foundVideos: Video[];
    let bad: { path: string; error: string }[];
    const scanJob = newJobId("scan");
    activeJob.current = scanJob;
    try {
      const result = await scanSource(sourceDir, scanJob);
      found = result.photos;
      foundVideos = result.videos;
      bad = [...result.unreadable];
    } catch (err) {
      if (isCancelled(err)) scanStopped();
      else {
        setScanError(String(err));
        setPhase("setup");
      }
      return;
    } finally {
      unlistenScan();
      activeJob.current = null;
    }
    if (scanCancelled.current) return scanStopped();

    // Step 2: index (hash + EXIF) photos by their identity file, then clips.
    // Already-copied and previously rejected items are hidden; unreadable files
    // are listed instead of aborting the scan.
    setScanStage("index");
    const unlistenIndex = await onIndexProgress((p) => {
      if (p.jobId === activeJob.current) setIndexProgress(p);
    });
    // Each index call is its own job; Cancel stops whichever is running.
    const index = async (paths: string[], kind: "photo" | "video") => {
      if (paths.length === 0) return byPath([]);
      if (scanCancelled.current) throw new Error("cancelled");
      const job = newJobId(`index-${kind}`);
      activeJob.current = job;
      return byPath(await indexMedia(destDir, paths, kind, job));
    };
    try {
      const photoPaths = found.map(identityPath).filter((x): x is string => !!x);
      const photoIndex = await index(photoPaths, "photo");
      const videoIndex = await index(foundVideos.map((v) => v.path), "video");

      // Decisions that couldn't be saved here before may get through now.
      const again = saver.dest() === destDir;
      if (again) await wait(savedWithin(flushSession(), WAIT_MS));

      const read = async () => {
        // This destination's review history, from every computer that works on
        // it: rejects are a permanent skip-list, accepted-but-not-copied
        // decisions are restored later (resume).
        const legacy = (await legacySessions?.get<LegacyRecord>(destDir)) ?? null;
        const record = await sessionOpen(destDir, legacy);
        const manifestNames = await renamedTargets(destDir).catch(() => []);
        // Categories, labels and clocks of the event this destination holds.
        const ev = await eventOpen(destDir);
        return { record, manifestNames, ev };
      };
      const { record, manifestNames, ev } = await wait(again ? saver.reread(read) : read());
      setSharedWith(record.otherComputers);

      // Rename autocomplete pool: manifest history (past copies) + names saved in
      // this destination's sessions. Merged, deduplicated, sorted.
      const pool = Array.from(new Set([...record.names, ...manifestNames])).sort((a, b) =>
        a.localeCompare(b),
      );
      const saved: Progress = { photos: record.photos, videos: record.videos, names: pool, labels: ev.labels };
      const event: EventSetup = {
        info: ev.event,
        categories: ev.categories,
        clocks: ev.clocks,
        adjust: cleanAdjusts(ev.adjust),
        photoAdjust: cleanAdjusts(ev.photoAdjust, true),
      };
      // Decisions this destination still didn't get stay in the review.
      const unsaved = again ? saver.unsaved() : null;
      const now = unsaved ? withUnsaved(saved, unsaved) : saved;
      const rev = now.photos;
      const vrev = now.videos;
      reviewedRef.current = { ...rev };
      videoReviewedRef.current = { ...vrev };
      setNames([...now.names].sort((a, b) => a.localeCompare(b)));
      setLabels(now.labels);
      setEventStored(unsaved ? patchedEvent(event, unsaved.event) : event);
      // Labels are compared, the rest of the event is queued.
      saver.open(destDir, saved, { ...unsaved?.event, labels: {} });
      setDestDir(destDir);
      setSessionError(null);
      if (unsaved) void flushSession();

      // One photo per content hash: the same file in two card folders is shown
      // and copied once. The copy with an ARW companion wins.
      const everything: Photo[] = [];
      const byHash = new Map<string, number>();
      const copied = new Map<string, { hasArw: boolean }>();
      let dupes = 0;
      for (const p of found) {
        const r = photoIndex.get(identityPath(p) ?? "");
        if (!r?.hash) {
          bad.push({ path: identityPath(p) ?? p.baseName, error: r?.error ?? "not indexed" });
          continue;
        }
        if (r.copied) copied.set(r.hash, r.copied);
        const photo = { ...p, hash: r.hash, meta: r.meta };
        const seen = byHash.get(r.hash);
        if (seen === undefined) {
          byHash.set(r.hash, everything.length);
          everything.push(photo);
        } else {
          dupes++;
          if (!everything[seen].arwPath && photo.arwPath) everything[seen] = photo;
        }
      }
      // Handled in an earlier session: hidden from the review, but a reject
      // can be restored and a photo copied without its ARW can still get it.
      const listed: Photo[] = [];
      const earlierNow: Record<string, EarlierStatus> = {};
      let skipped = 0;
      for (const p of everything) {
        const hash = p.hash!;
        const c = copied.get(hash);
        if (c) {
          skipped++;
          // Listed for its labels; a pair whose ARW stayed behind can still get it.
          earlierNow[hash] = c.hasArw || !p.jpgPath || !p.arwPath ? "copied" : "noRaw";
        } else if (rev[hash]?.kind === "reject") {
          skipped++;
          earlierNow[hash] = "rejected";
        }
        listed.push(p);
      }
      // Shooting order: capture time first (folders and file-number resets
      // don't matter), then name for files without EXIF time.
      listed.sort(byCaptureTime);
      const remaining = listed.filter((p) => !earlierNow[p.hash!]);

      const remainingVideos: Video[] = [];
      const seenVideos = new Set<string>();
      let skippedVideos = 0;
      for (const v of foundVideos) {
        const r = videoIndex.get(v.path);
        if (!r?.hash) {
          bad.push({ path: v.path, error: r?.error ?? "not indexed" });
          continue;
        }
        if (seenVideos.has(r.hash)) {
          dupes++;
          continue;
        }
        seenVideos.add(r.hash);
        if (r.copied || vrev[r.hash]?.kind === "reject") {
          skippedVideos++;
          continue;
        }
        remainingVideos.push({ ...v, hash: r.hash });
      }

      setUnreadable(bad);
      setDuplicates(dupes);
      setShootPhotos([...everything].sort(byCaptureTime));
      setFilteredOut(skipped);
      setEarlier(earlierNow);
      setPhotos(listed);
      // Start on previews right away: the scan report reads their clipping
      // stats, and review opens on ready pictures.
      void warmPreviews(
        remaining.flatMap((p) => (p.hash && p.jpgPath ? [{ hash: p.hash, path: p.jpgPath }] : [])),
      ).catch((err) => console.error("Preview warm-up failed:", err));
      setFilteredOutVideos(skippedVideos);
      setVideos(remainingVideos);
      setPhase("scanned");
    } catch (err) {
      if (isCancelled(err)) scanStopped();
      else {
        setScanError(String(err));
        setPhase("setup");
      }
    } finally {
      unlistenIndex();
      activeJob.current = null;
      setScanStage(null);
      // Cancelled or failed: the last review is still the open one, and what
      // it couldn't save meanwhile is due.
      saver.resume();
      if (saver.hasUnsaved()) saveSession();
    }
  }

  function resetToSetup() {
    if (phase === "summary") scanWaits.current = false;
    setPhase("setup");
    setScanProgress(null);
    setIndexProgress(null);
    setScanStage(null);
    setScanError(null);
  }

  /** Set up the review of the last scan. Returns whether anything is left to
   * decide. */
  function seedReview(): boolean {
    // Restore decisions from a prior session, and start at the first photo
    // still undecided (resume where you left off). Earlier sessions' rejects
    // never get here (the scan hides them), so any reject saved was
    // made in this session, e.g. before stepping back to the results screen.
    const saved = reviewedRef.current;
    const seeded: (Decision | undefined)[] = photos.map((p, i) => {
      // Copied this session: its accept left the session record for the
      // manifest, but the review still shows it as kept.
      if (p.hash && copyStateRef.current[p.hash]) return decisionsRef.current[i];
      // Rejected or copied earlier: out of this session's numbers.
      const before = p.hash ? earlierRef.current[p.hash] : undefined;
      if (before === "rejected" || before === "copied") return undefined;
      const r = p.hash ? saved[p.hash] : undefined;
      return r ? { kind: r.kind, includeArw: r.includeArw, newName: r.newName } : undefined;
    });
    const firstUndecided = seeded.findIndex((d, i) => d === undefined && !isHidden(photos[i].hash));
    const start = firstUndecided === -1 ? lastShown() : firstUndecided;
    setPhotoDecisions(seeded);
    setReviewIndex(start);

    // Generate every preview in the background, starting where review starts.
    const order = [...photos.slice(start), ...photos.slice(0, start)].filter(
      (p) => !isHidden(p.hash),
    );
    void warmPreviews(
      order.flatMap((p) => (p.hash && p.jpgPath ? [{ hash: p.hash, path: p.jpgPath }] : [])),
    ).catch((err) => console.error("Preview warm-up failed:", err));
    // Only photos from earlier sessions: they are in the grid's filters.
    setReviewMode(photos.length > 0 && reviewTotal === 0 ? "grid" : "single");
    setCompareSet([]);

    // Seed video decisions the same way and resume at the first undecided clip.
    const videoReviewed = videoReviewedRef.current;
    const seededV: (Decision | undefined)[] = videos.map((v, i) => {
      if (isLocked(v.hash)) return videoDecisionsRef.current[i];
      const r = v.hash ? videoReviewed[v.hash] : undefined;
      return r?.kind === "accept"
        ? { kind: "accept", includeArw: false, newName: r.newName }
        : r?.kind === "reject"
          ? { kind: "reject", includeArw: false, newName: r.newName }
          : undefined;
    });
    const firstUndecidedV = seededV.findIndex((d) => d === undefined);
    setClipDecisions(seededV);
    setVideoIndex(firstUndecidedV === -1 ? Math.max(0, videos.length - 1) : firstUndecidedV);
    const clipsFirst = firstUndecided === -1 && (firstUndecidedV !== -1 || reviewTotal === 0);
    setMediaTab(photos.length === 0 || (clipsFirst && videos.length > 0) ? "videos" : "photos");
    setReviewed(photos);
    return firstUndecided !== -1 || firstUndecidedV !== -1;
  }

  /** The last photo of the review. */
  function lastShown(): number {
    let i = photos.length - 1;
    while (i > 0 && isHidden(photos[i].hash)) i--;
    return Math.max(0, i);
  }

  function startReview() {
    if (seedReview()) openReview();
    else openDone(false);
  }

  /** Show the review; a copy started in Done goes on, but Done won't pick up
   * what is decided from now on. */
  function openReview() {
    scanWaits.current = false;
    finishAfterCopy.current = false;
    setCopyStage((s) => (s === "done" ? "idle" : s));
    setPhase("review");
  }

  function showChoose(index?: number) {
    if (reviewed !== photos) seedReview();
    if (index !== undefined) {
      setMediaTab("photos");
      showSingle(index);
    }
    openReview();
  }

  function openDone(byDecision: boolean) {
    scanWaits.current = false;
    setDoneByDecision(byDecision);
    setPhase("summary");
  }

  function showDone() {
    if (reviewed !== photos) seedReview();
    openDone(false);
  }

  /** Accepted items that still need copying, from the latest decisions. */
  function pendingJobs(): { photos: CopyJob[]; videos: VideoJob[] } {
    const jobs: CopyJob[] = [];
    photos.forEach((p, i) => {
      const d = decisionsRef.current[i];
      // Queued "add RAW" of an earlier photo counts; copying/copied don't.
      if (d?.kind !== "accept" || !p.hash || copyStateRef.current[p.hash]) return;
      jobs.push({
        baseName: p.baseName,
        jpgPath: p.jpgPath,
        arwPath: p.arwPath,
        hash: p.hash,
        includeArw: d.includeArw,
        newName: d.newName || undefined,
      });
    });
    const videoJobs: VideoJob[] = [];
    videos.forEach((v, i) => {
      const d = videoDecisionsRef.current[i];
      if (d?.kind !== "accept" || !v.hash || isLocked(v.hash)) return;
      videoJobs.push({
        baseName: v.baseName,
        path: v.path,
        hash: v.hash,
        newName: d.newName || undefined,
      });
    });
    return { photos: jobs, videos: videoJobs };
  }

  /** The copy asked for in Done is over: Done sums it up. */
  function showSummary() {
    finishAfterCopy.current = false;
    setCopyStage("done");
  }

  /**
   * Copy every accepted item not copied yet. Runs in the background: the
   * review stays usable, and the copied items are locked as they finish.
   * `only` leaves the others waiting. Not while a scan is about to replace
   * the review.
   */
  async function copyNow(only?: ReadonlySet<string>) {
    const dest = saver.dest();
    if (!dest || copyJob.current || scanWaits.current) return;
    const all = pendingJobs();
    const known = new Set([...all.photos, ...all.videos].map((j) => j.hash));
    const pending = only
      ? { photos: all.photos.filter((j) => only.has(j.hash)), videos: all.videos.filter((j) => only.has(j.hash)) }
      : all;
    const hashes = [...pending.photos, ...pending.videos].map((j) => j.hash);
    if (hashes.length === 0) {
      if (finishAfterCopy.current) showSummary();
      return;
    }

    const job = newJobId("copy");
    copyJob.current = job;
    copyStopped.current = false;
    let ended = () => {};
    copyRun.current = new Promise<void>((resolve) => (ended = resolve));
    updateCopyState((prev) => {
      const next = { ...prev };
      for (const h of hashes) next[h] = "copying";
      return next;
    });
    setCopyStage("copying");
    setCopyProgress(null);
    setCopyCancelled(false);
    setCancelling(false);
    await savedWithin(flushSession(), WAIT_MS);
    const unlisten = await onCopyProgress((p) => {
      if (p.jobId === job) setCopyProgress(p);
    });

    let cancelled = false;
    try {
      const report = await copyMedia(dest, job, pending.photos, pending.videos, () => copyStopped.current);
      cancelled = report.cancelled;
      setCopyCancelled(cancelled);
      setCopyReport((prev) => mergeReports(prev, report.photos));
      if (pending.videos.length > 0) setVideoReport((prev) => mergeReports(prev, report.videos));
      const copied = new Set([
        ...report.photos.copiedHashes,
        ...report.photos.alreadyCopied,
        ...report.videos.copiedHashes,
        ...report.videos.alreadyCopied,
      ]);
      updateCopyState((prev) => {
        const next = { ...prev };
        for (const h of hashes) {
          if (copied.has(h)) next[h] = "copied";
          else delete next[h]; // failed or not reached: pending again
        }
        return next;
      });
      // Copied media now lives in the manifest. Accepts that failed stay in
      // the session (with their ARW and rename choices) for the next try.
      reviewedRef.current = pruneCopied(reviewedRef.current, report.photos);
      videoReviewedRef.current = pruneCopied(videoReviewedRef.current, report.videos);
      // Copied is final: changes with nothing left to take back go.
      for (const media of ["photos", "videos"] as const) {
        const labels = stateOf(media).labels;
        setUndo(media, undoStack.current[media].filter((e) => canRevert(labels, e, isCopied)));
      }
    } catch (err) {
      setCopyReport((prev) => mergeReports(prev, emptyReport([String(err)])));
      updateCopyState((prev) => {
        const next = { ...prev };
        for (const h of hashes) delete next[h];
        return next;
      });
      cancelled = true; // don't loop on a broken destination
    } finally {
      copyJob.current = null;
      copyRun.current = null;
      ended();
      setCancelling(false);
      unlisten();
      void saveSession();
      setCopyStage("idle");
    }

    if (finishAfterCopy.current) {
      // Photos accepted while that copy ran get their turn before the summary
      // (failed ones once more with them, but never in a loop).
      const more = pendingJobs();
      const fresh = [...more.photos, ...more.videos].map((j) => j.hash).filter((h) => !known.has(h));
      if (!cancelled && fresh.length > 0) void copyNow(only && new Set(fresh));
      else showSummary();
    }
  }

  async function finish(only?: readonly string[]) {
    if (scanWaits.current) return;
    finishAfterCopy.current = true;
    showDone();
    // A running copy sums up when it ends.
    if (!copyJob.current) await copyNow(only && new Set(only));
  }

  function stopCopy() {
    const id = copyJob.current;
    if (!id) return;
    copyStopped.current = true;
    void cancelWhile(id, () => copyJob.current === id).catch((err) => console.error("Cancel failed:", err));
  }

  function cancelCopy() {
    setCancelling(true);
    finishAfterCopy.current = false;
    stopCopy();
  }

  function stateOf(media: MediaTab): DecisionState {
    return media === "photos"
      ? {
          decisions: decisionsRef.current,
          earlier: earlierRef.current,
          reviewed: reviewedRef.current,
          drafts: draftsRef.current,
          labels: labelsRef.current,
        }
      : {
          decisions: videoDecisionsRef.current,
          earlier: {},
          reviewed: videoReviewedRef.current,
          drafts: draftsRef.current,
          labels: {},
        };
  }

  function setStateOf(media: MediaTab, state: DecisionState) {
    setDrafts(state.drafts);
    if (media === "photos") {
      setPhotoDecisions(state.decisions);
      setEarlier(state.earlier);
      reviewedRef.current = state.reviewed;
      setLabels(state.labels);
    } else {
      setClipDecisions(state.decisions);
      videoReviewedRef.current = state.reviewed;
    }
  }

  /** The one way decisions change: applied, saved to the session soon, and
   * recorded for undo. `at`: the photo undo goes back to, when it isn't the
   * one changed last. */
  function commit(media: MediaTab, changes: Change[], at?: number) {
    const before = stateOf(media).decisions;
    const { state, entry } = applyChanges(stateOf(media), changes);
    if (!entry) return;
    if (at !== undefined) entry.at = at;
    undoNotes.current.set(entry, { seq: ++undoSeq.current, inDone: phase === "summary", byAll: rawByAll.current });
    if (media === "photos") rawChosen(before, state.decisions, entry.items.map((s) => s.index));
    setStateOf(media, state);
    setUndo(media, pushUndo(undoStack.current[media], entry));
    void saveSession();
  }

  /** The ARW of these photos was changed: it is their own choice from now on. */
  function rawChosen(before: (Decision | undefined)[], after: (Decision | undefined)[], indices: number[]) {
    const own = new Set(
      indices.filter((i) => before[i]?.includeArw !== after[i]?.includeArw).map((i) => photos[i]?.hash),
    );
    if (own.size > 0) rawByAll.current = new Set([...rawByAll.current].filter((h) => !own.has(h)));
  }

  function rawForAll(on: boolean) {
    const kept = photos.flatMap((p, index) => {
      const d = decisionsRef.current[index];
      return d?.kind === "accept" && p.hash && p.jpgPath && p.arwPath && !isLocked(p.hash)
        ? [{ index, hash: p.hash, raw: d.includeArw }]
        : [];
    });
    const { indices, byAll } = rawForAllChange(on, kept, rawByAll.current);
    commit("photos", indices.map((i) => attrsChange(i, { ...attrsAt(i), includeArw: on })));
    rawByAll.current = byAll;
  }

  /** Being copied or copied this session: the decision stays as it is. */
  function isCopied(hash: string | undefined): boolean {
    return !!hash && !!copyStateRef.current[hash];
  }

  /** The last change that can be taken back now. One of photos being copied
   * waits: the copy may fail. */
  function lastChange(media: MediaTab): UndoEntry | undefined {
    const { labels } = stateOf(media);
    const stack = undoStack.current[media];
    let i = stack.length - 1;
    while (i >= 0 && !canRevert(labels, stack[i], isCopied)) i--;
    return stack[i];
  }

  function undoLast() {
    const seq = (media: MediaTab) => {
      const last = lastChange(media);
      return last ? (undoNotes.current.get(last)?.seq ?? 0) : -1;
    };
    undo(seq("videos") > seq("photos") ? "videos" : "photos");
  }

  function undo(media: MediaTab): number[] | null {
    const entry = lastChange(media);
    if (!entry) return null;
    setUndo(media, undoStack.current[media].filter((e) => e !== entry));
    const before = stateOf(media);
    const { state, indices } = revert(before, entry, isCopied);
    // An undone verdict keeps its name and ARW choice.
    for (const i of indices) {
      const d = before.decisions[i];
      const h = itemsOf(media)[i]?.hash;
      if (!d || !h || state.decisions[i]) continue;
      const draft = draftOf(media, i, d);
      if (draft) state.drafts[h] = draft;
      else delete state.drafts[h];
    }
    const note = undoNotes.current.get(entry);
    if (media === "photos" && note) rawByAll.current = note.byAll;
    setStateOf(media, state);
    void saveSession();
    // Undone in Done: back to where the decision was taken, unless that was
    // Done itself.
    if (phase === "summary" && note?.inDone) return indices;
    const fromDone = phase === "summary";
    if (fromDone) {
      setMediaTab(media);
      setReviewMode("single");
      openReview();
    }
    if (media === "videos") {
      setVideoIndex(indices[0]);
    } else if (fromDone || reviewMode !== "grid") {
      // Back to the photo, unless it went back among the earlier rejects.
      const back = entry.at === undefined ? indices : [entry.at, ...indices];
      const shown = back.find((i) => !isHidden(photos[i]?.hash));
      if (shown !== undefined) setReviewIndex(shown);
    }
    return indices;
  }

  const draftFor = useCallback((hash: string | undefined) => (hash ? drafts[hash] : undefined), [drafts]);

  function itemsOf(media: MediaTab): readonly { hash?: string }[] {
    return media === "photos" ? photos : videos;
  }

  /** These as a draft, or null when they are a fresh item's: nothing to keep. */
  function draftOf(media: MediaTab, i: number, { includeArw, newName }: Attrs): Attrs | null {
    const fresh = media === "photos" && settings.defaultArw && !!photos[i]?.arwPath;
    return newName === "" && includeArw === fresh ? null : { includeArw, newName };
  }

  function keepDraft(media: MediaTab, index: number, attrs: Attrs | null) {
    const h = itemsOf(media)[index]?.hash;
    if (!h) return;
    const next = { ...draftsRef.current };
    const draft = attrs && !stateOf(media).decisions[index] && draftOf(media, index, attrs);
    if (draft) next[h] = draft;
    else if (h in next) delete next[h];
    else return;
    setDrafts(next);
  }

  /** What photo `i` would be decided with now. */
  function attrsAt(i: number): Attrs {
    const p = photos[i];
    return attrsFor(decisionsRef.current[i], draftsRef.current[p?.hash ?? ""], !!p?.arwPath, settings.defaultArw);
  }

  /** New name / ARW choice for photo `i`: a decided one keeps its verdict, an
   * undecided one gets it as a draft for when it is decided. */
  function attrsChange(i: number, attrs: Attrs): Change {
    const d = decisionsRef.current[i];
    const hash = photos[i]?.hash;
    return d
      ? { index: i, hash, decision: { ...d, ...attrs } }
      : { index: i, hash, decision: undefined, draft: draftOf("photos", i, attrs) };
  }

  /** Item `i` without a decision; its name and ARW choice stay. */
  function cleared(media: MediaTab, i: number): Change {
    const d = stateOf(media).decisions[i];
    return { index: i, hash: itemsOf(media)[i]?.hash, decision: undefined, draft: d && draftOf(media, i, d) };
  }

  function toggleArwMany(all: number[]) {
    const withArw = all.filter((i) => photos[i]?.arwPath && !isLocked(photos[i]?.hash));
    const attrs = withArw.map(attrsAt);
    const left = rawLeftOf(all);
    const on = !(attrs.every((a) => a.includeArw) && left.every(isQueued));
    commit("photos", [
      ...addRawChanges(left, on),
      ...withArw.map((i, k) => attrsChange(i, { ...attrs[k], includeArw: on })),
    ]);
  }

  function renameMany(all: number[], name: string) {
    const newName = sanitizeName(name);
    const open = all.filter((i) => !isLocked(photos[i]?.hash));
    commit("photos", open.map((i) => attrsChange(i, { ...attrsAt(i), newName })));
    rememberName("accept", newName);
  }

  function decideAt(
    index: number,
    kind: DecisionKind,
    opts: { includeArw: boolean; newName: string },
  ) {
    const hash = photos[index]?.hash;
    const restoring =
      !!hash && earlierRef.current[hash] === "rejected" && !copyStateRef.current[hash];
    if (restoring) {
      // Rejected earlier: any other verdict brings it back into the review.
      if (kind === "reject") return;
    } else if (isLocked(hash)) {
      // A photo being copied (or copied) keeps its decision.
      return;
    }
    // Store the name the file will really get, so autocomplete offers it back.
    const newName = sanitizeName(opts.newName);
    commit("photos", [
      {
        index,
        hash,
        decision: { kind, includeArw: opts.includeArw, newName },
        earlier: restoring ? null : undefined,
      },
    ]);
    rememberName(kind, newName);
  }

  function changeAttrs(media: MediaTab, index: number, attrs: Attrs) {
    const hash = itemsOf(media)[index]?.hash;
    const d = stateOf(media).decisions[index];
    if (!d || isLocked(hash)) return;
    const newName = sanitizeName(attrs.newName);
    commit(media, [{ index, hash, decision: { ...d, includeArw: attrs.includeArw, newName } }]);
    rememberName(d.kind, newName);
  }

  function keepOnlyCurrent(frames: number[], opts: { includeArw: boolean; newName: string }) {
    const at = reviewIndex;
    const hash = photos[at]?.hash;
    if (isLocked(hash)) return;
    const newName = sanitizeName(opts.newName);
    const rest = frames.filter((i) => i !== at && !isLocked(photos[i]?.hash));
    commit(
      "photos",
      [
        ...rest.map((i) => ({ index: i, hash: photos[i]?.hash, decision: verdict(i, "reject") })),
        { index: at, hash, decision: { kind: "accept", includeArw: opts.includeArw, newName } },
      ],
      at,
    );
    rememberName("accept", newName);
    advanceFrom(Math.max(at, ...frames));
  }

  /** Verdict `kind` (or none) for a photo, keeping its ARW and name choices. */
  function verdict(i: number, kind: DecisionKind | null): Decision | undefined {
    return kind ? { kind, ...attrsAt(i) } : undefined;
  }

  /** Photos rejected earlier among `all`, brought back with verdict `kind`. */
  function restoreChanges(all: number[], kind: DecisionKind | null): Change[] {
    return all
      .filter((i) => {
        const h = photos[i]?.hash;
        return !!h && earlierRef.current[h] === "rejected" && !copyStateRef.current[h];
      })
      .map((i) => ({ index: i, hash: photos[i].hash, decision: verdict(i, kind), earlier: null }));
  }

  function decideMany(all: number[], kind: DecisionKind | null) {
    const open = all.filter((i) => !isLocked(photos[i]?.hash));
    // Rejected earlier and given another verdict: restored with it.
    const restored = kind === "reject" ? [] : restoreChanges(all, kind);
    commit("photos", [
      ...restored,
      ...open.map((i) => (kind ? { index: i, hash: photos[i]?.hash, decision: verdict(i, kind) } : cleared("photos", i))),
    ]);
  }

  function restorePhotos(all: number[], kind: DecisionKind | null) {
    commit("photos", restoreChanges(all, kind));
  }

  /** The photos copied without their ARW, among `all`. */
  function rawLeftOf(all: number[]): number[] {
    return all.filter((i) => {
      const h = photos[i]?.hash;
      return !!h && earlierRef.current[h] === "noRaw" && !copyStateRef.current[h];
    });
  }

  function isQueued(i: number): boolean {
    return decisionsRef.current[i]?.kind === "accept";
  }

  /** Queue or unqueue the ARW of photos copied without it. */
  function addRawChanges(indices: number[], on: boolean): Change[] {
    return indices.map((i) => ({
      index: i,
      hash: photos[i].hash,
      decision: on ? { kind: "accept" as const, includeArw: true, newName: "" } : undefined,
    }));
  }

  function toggleAddRaw(all: number[]) {
    const left = rawLeftOf(all);
    commit("photos", addRawChanges(left, !left.every(isQueued)));
  }

  // --- event: categories and labels ---
  /** Names of the built-in categories in the language shown now. */
  const builtinNames = t.event.builtin;

  /** `soon`: save after a pause, for changes that come in a stream (sliders). */
  function updateEvent(delta: Omit<EventDelta, "labels">, soon = false) {
    setEventStored(patchedEvent(eventRef.current, delta));
    saver.changeEvent(delta);
    if (soon) saveSession();
    else void flushSession();
  }

  function pickTemplate(id: TemplateId) {
    const cur = eventRef.current;
    // Built-ins never saved (never used) don't come along: the kind picked says
    // which categories there are now. A kind picked by mistake leaves nothing
    // behind: its categories go again while no photo is in them.
    const used = new Set<string>();
    for (const o of Object.values(labelsRef.current)) for (const k of Object.keys(o)) used.add(k);
    for (const ls of photoLabels) for (const l of ls) used.add(l.id);
    const all = [eventEn.templates.categories, eventPl.templates.categories];
    const drop = unusedFromOthers(id, orderCategories(cur.categories), all, (c) => used.has(c));
    const kept = Object.fromEntries(Object.entries(cur.categories).filter(([k]) => !drop.includes(k)));
    const added = templateCategories(id, orderCategories(kept), t.event.templates.categories, all);
    const removed = Object.fromEntries(drop.map((k) => [k, null]));
    updateEvent({ event: { template: id, agenda: null }, categories: { ...removed, ...added } });
  }

  function deleteCategory(id: string) {
    const cur = eventRef.current;
    if (cur.info.template) {
      updateEvent({ categories: { [id]: null } });
      return;
    }
    // An event from before 1.5.1 always showed partners, group and breaks.
    // Deleting one makes it a big event: the other built-ins are saved so
    // they stay, and from then on any category can go.
    updateEvent({
      event: { template: "bigEvent" },
      categories: { ...missingBuiltins(cur.categories, builtinNames), [id]: null },
    });
  }

  function labelWithName(all: number[], typed: string) {
    const name = typed.trim();
    if (!name) return;
    const key = name.toLocaleLowerCase();
    let id = categoryList.find((c) => c.name.trim().toLocaleLowerCase() === key)?.id;
    if (!id) {
      id = newCategoryId("c");
      updateEvent({ categories: addCategories(categoryList, [{ id, category: { kind: "custom", name, order: 0 } }]) });
    }
    const has = (i: number) => photoLabels[i]?.some((l) => l.id === id) ?? false;
    const target = id;
    labelPhotos(all.filter((i) => photos[i]?.hash && !has(i)).map((index) => ({ index, patch: { [target]: true } })));
  }

  /** Label changes for photos, undoable like decisions. The built-in
   * categories are saved with the first label, named in this language. */
  function labelPhotos(patches: { index: number; patch: LabelPatch }[]) {
    const changes = patches
      .filter((p) => photos[p.index]?.hash && Object.keys(p.patch).length)
      .map(({ index, patch }) => ({
        index,
        hash: photos[index].hash,
        decision: decisionsRef.current[index],
        labels: patch,
      }));
    if (!changes.length) return;
    const builtins = missingBuiltins(eventRef.current.categories, builtinNames, eventRef.current.info.template);
    if (Object.keys(builtins).length) updateEvent({ categories: builtins });
    commit("photos", changes);
  }

  const categories = useMemo(
    () => withBuiltins(eventStored.categories, builtinNames, eventStored.info.template),
    [eventStored.categories, builtinNames, eventStored.info.template],
  );
  const categoryList = useMemo(() => orderCategories(categories), [categories]);
  const event = useMemo(() => ({ ...eventStored, categories }), [eventStored, categories]);
  // The agenda switched off: lectures stay as categories, by hand only.
  const day = agendaDay(eventStored.info);
  const slots = useMemo(() => lectureSlots(categories, day), [categories, day]);
  const autoLabels = useMemo(
    () => photos.map((p) => autoCategory(correctedMs(p.meta, eventStored.clocks), slots, day)),
    [photos, eventStored.clocks, day, slots],
  );
  const photoLabels = useMemo(
    () => photos.map((p, i) => effectiveLabels(p.hash ? labels[p.hash] : undefined, autoLabels[i], categories)),
    [photos, labels, autoLabels, categories],
  );

  function toggleLabel(all: number[], id: string) {
    const cat = categories[id];
    const indices = all.filter((i) => photos[i]?.hash);
    if (!cat || !indices.length) return;
    const has = (i: number) => photoLabels[i]?.some((l) => l.id === id) ?? false;
    const on = !indices.every(has);
    labelPhotos(
      indices
        .filter((i) => has(i) !== on)
        .map((index) => ({ index, patch: togglePatch(on, id, categories) })),
    );
  }

  // Faces: counted in the background for every listed photo with a JPG.
  useEffect(() => {
    if (!settings.detectFaces) {
      stopCountingFaces();
      return;
    }
    const items = photos.flatMap((p) => (p.hash && p.jpgPath ? [{ hash: p.hash, path: p.jpgPath }] : []));
    if (items.length) countFaces(items, true);
  }, [photos, settings.detectFaces]);
  // Recomputed as counts arrive, but only a changed suggestion re-renders
  // (counts come in several times a second during a scan).
  const [groupSuggested, setGroupSuggested] = useState<boolean[]>([]);
  useEffect(() => {
    const update = () => {
      const next = photos.map(
        (p, i) =>
          settings.detectFaces &&
          !!p.hash &&
          !!categories[GROUP_ID] &&
          suggestsGroup(faceCount(p.hash), labels[p.hash], photoLabels[i], settings.groupFaces),
      );
      setGroupSuggested((prev) => (prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next));
    };
    update();
    return subscribeFaces(update);
  }, [photos, labels, photoLabels, categories, settings.detectFaces, settings.groupFaces]);

  function acceptGroup(all: number[]) {
    labelPhotos(all.filter((i) => groupSuggested[i]).map((index) => ({ index, patch: { [GROUP_ID]: true } })));
  }

  function dismissGroup(all: number[]) {
    labelPhotos(all.filter((i) => groupSuggested[i]).map((index) => ({ index, patch: { [GROUP_ID]: false } })));
  }

  function toggleLabelKey(all: number[], key: number) {
    const cat = categoryList.find((c) => c.key === key);
    if (cat) toggleLabel(all, cat.id);
  }

  function resetLabels(all: number[]) {
    labelPhotos(
      all.map((index) => {
        const h = photos[index]?.hash;
        return { index, patch: resetAutoPatch(h ? labelsRef.current[h] : undefined, categories) };
      }),
    );
  }

  function decideCurrent(
    kind: DecisionKind,
    opts: { includeArw: boolean; newName: string },
  ) {
    decideAt(reviewIndex, kind, opts);
    advanceFrom(reviewIndex);
  }

  /** On to the photo after `i`, past those already copied; Done follows the
   * last one. */
  function advanceFrom(i: number) {
    const next = nextReviewable(i, 1);
    if (next === undefined) openDone(true);
    else setReviewIndex(next);
  }

  /** The next photo from `i` in direction `step` that isn't copied yet. */
  function nextReviewable(i: number, step: 1 | -1): number | undefined {
    let j = i + step;
    while (j >= 0 && j < photos.length && isHidden(photos[j]?.hash)) {
      j += step;
    }
    return j >= 0 && j < photos.length ? j : undefined;
  }

  // --- video review ---
  function decideVideoCurrent(kind: DecisionKind, opts: { newName: string }) {
    const index = videoIndex;
    const clip = videos[index];
    if (!isLocked(clip?.hash)) {
      const newName = sanitizeName(opts.newName);
      commit("videos", [
        { index, hash: clip?.hash, decision: { kind, includeArw: false, newName } },
      ]);
      // A new rename target joins the shared autocomplete pool.
      rememberName(kind, newName);
    }
    if (index + 1 < videos.length) setVideoIndex(index + 1);
    else openDone(true);
  }

  function clearVideoAt(index: number) {
    if (isLocked(videos[index]?.hash)) return;
    commit("videos", [cleared("videos", index)]);
  }

  function videoPrev() {
    setVideoIndex((i) => Math.max(0, i - 1));
  }

  function goToVideo(index: number) {
    setVideoIndex(Math.max(0, Math.min(index, videos.length - 1)));
  }

  // --- compare sub-mode ---
  function startCompareSelect(seed: number[] = [reviewIndex]) {
    setCompareSet(seed.slice(0, COMPARE_MAX));
    setReviewMode("select");
  }

  function toggleComparePick(index: number) {
    setCompareSet((prev) => {
      if (prev.includes(index)) return prev.filter((i) => i !== index);
      if (prev.length >= COMPARE_MAX) return prev; // capped
      return [...prev, index];
    });
  }

  function openCompare() {
    if (compareSet.length < 2) return;
    setCompareFrom("single");
    setReviewMode("compare");
  }

  function compareIndices(indices: number[]) {
    const picked = [...new Set(indices)].sort((a, b) => a - b).slice(0, COMPARE_MAX);
    if (picked.length < 2) return;
    setCompareFrom(reviewMode === "grid" ? "grid" : "single");
    setCompareSet(picked);
    setReviewMode("compare");
  }

  function cancelCompare() {
    setReviewMode(compareFrom);
    setCompareSet([]);
  }

  function finishCompare() {
    if (compareFrom === "grid") {
      // The grid shows every verdict already; just go back to it.
      setReviewMode("grid");
      setCompareSet([]);
      return;
    }
    setReviewMode("single");
    // Advance past the frames just compared to the next undecided one.
    const from = compareSet.length ? Math.max(...compareSet) + 1 : reviewIndex;
    let idx = from;
    while (idx < photos.length && (decisions[idx] || isHidden(photos[idx]?.hash))) idx++;
    setCompareSet([]);
    if (idx < photos.length) setReviewIndex(idx);
    else {
      setReviewIndex(lastShown());
      openDone(true);
    }
  }

  function reviewPrev() {
    setReviewIndex((i) => nextReviewable(i, -1) ?? i);
  }

  /** The next photo without deciding this one. */
  function reviewNext() {
    setReviewIndex((i) => nextReviewable(i, 1) ?? i);
  }

  function goToReview(index: number) {
    setReviewIndex(Math.max(0, Math.min(index, photos.length - 1)));
  }

  function showGrid() {
    setCompareSet([]);
    setReviewMode("grid");
  }

  function showSingle(index?: number) {
    if (index !== undefined) goToReview(index);
    setCompareSet([]);
    setReviewMode("single");
  }

  function backToResult() {
    scanWaits.current = false;
    setPhase("scanned");
  }

  const canProceed = !!scanFolders(folders) && !startingNow;

  const numbers = useMemo(() => {
    let n = 0;
    return photos.map((p) => (p.hash && earlier[p.hash] ? 0 : ++n));
  }, [photos, earlier]);
  const reviewTotal = numbers.reduce((m, x) => Math.max(m, x), 0);

  const tally = useMemo(() => {
    if (reviewed !== photos) return null;
    const inReview = [...decisions.filter((_, i) => numbers[i] > 0), ...videoDecisions];
    return {
      left: reviewTotal + videos.length - inReview.filter(Boolean).length,
      kept: inReview.filter((d) => d?.kind === "accept").length,
    };
  }, [reviewed, photos, videos, decisions, videoDecisions, numbers, reviewTotal]);

  function countPending(): number {
    const open = (ds: (Decision | undefined)[], items: { hash?: string }[]) =>
      ds.filter((d, i) => d?.kind === "accept" && !copyState[items[i]?.hash ?? ""]).length;
    return open(decisions, photos) + open(videoDecisions, videos);
  }

  const value: AppState = {
    folders,
    destDir,
    sourceDir,
    scanCount,
    cardSession,
    loading,
    chooseFolder,
    canProceed,
    phase,
    photos,
    videos,
    scanProgress,
    scanError,
    scanStage,
    indexProgress,
    unreadable,
    shootPhotos,
    filteredOut,
    filteredOutVideos,
    duplicates,
    sharedWith,
    startScan,
    cancelScan,
    resetToSetup,
    reviewIndex,
    decisions,
    nameSuggestions,
    startReview,
    showChoose,
    showDone,
    doneByDecision,
    tally,
    decideCurrent,
    decideAt,
    keepOnlyCurrent,
    changeAttrs,
    canMove: (step) => nextReviewable(reviewIndex, step) !== undefined,
    reviewPrev,
    reviewNext,
    goToReview,
    backToResult,
    mediaTab,
    setMediaTab,
    videoIndex,
    videoDecisions,
    decideVideoCurrent,
    videoPrev,
    clearVideoAt,
    goToVideo,
    reviewMode,
    compareSet,
    showGrid,
    showSingle,
    decideMany,
    compareIndices,
    startCompareSelect,
    toggleComparePick,
    openCompare,
    cancelCompare,
    finishCompare,
    copyStage,
    copyProgress,
    copyReport,
    videoReport,
    copyState,
    pendingCopies: countPending(),
    copyNow: () => copyNow(),
    finish,
    mayRestart,
    cancelCopy,
    cancelling,
    copyCancelled,
    sessionError,
    retrySave: flushSession,
    earlier,
    reviewTotal,
    photoNumber: (i: number) => numbers[i] ?? 0,
    restorePhotos,
    toggleAddRaw,
    undo,
    undoLast,
    undoDepth,
    draftFor,
    keepDraft,
    toggleArwMany,
    rawForAll,
    renameMany,
    event,
    categoryList,
    updateEvent,
    pickTemplate,
    deleteCategory,
    labelWithName,
    labels,
    photoLabels,
    autoLabels,
    toggleLabel,
    toggleLabelKey,
    resetLabels,
    groupSuggested,
    acceptGroup,
    dismissGroup,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppState(): AppState {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useAppState must be used within <AppProvider>");
  return ctx;
}
