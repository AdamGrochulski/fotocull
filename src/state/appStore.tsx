import {
  createContext,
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
import { indexMedia, onIndexProgress, type IndexProgress } from "../lib/index";
import { cancelJob, cancellableWait, isCancelled, newJobId } from "../lib/jobs";
import { warmPreviews } from "../lib/previews";
import { withRecent } from "../lib/settingsStore";
import { newCardSession, type CardSession } from "./cardSession";
import { folderChoice, NO_FOLDERS, scanFolders, type Folders } from "./folderChoice";
import { mayQuit, mayScan, saveAll, savedWithin, WAIT_MS } from "./leaving";
import { progressSaver, withUnsaved, type Progress } from "./saving";
import { byPath, sortClips, sortPhotos, type Unread } from "./scanResult";
import { useSettings } from "./settings";
import { saveWith } from "./saveNow";
import { useCompare, type CompareActions } from "./useCompare";
import { useCopy, type CopyActions } from "./useCopy";
import { useDecisions, type DecisionActions } from "./useDecisions";
import { eventOf, patchedEvent, useLabels, type LabelActions } from "./useLabels";
import { useReviewData, type MediaTab } from "./useReviewData";
import { useT } from "../i18n";
import { sessionOpen, type LegacyRecord } from "../lib/session";
import { eventOpen } from "../lib/event";
import type { FolderRole } from "../types/fs";
import { identityPath, type Photo } from "../types/photo";
import type { Video } from "../types/video";
import type { Decision, DecisionKind } from "../types/review";
import type { Attrs, EarlierStatus } from "./decisions";

const KEY_SOURCE = "sourceDir";
const KEY_DEST = "destDir";

/** Where versions before 1.4 kept review progress, keyed by destination path.
 * Read once per destination to import it; sessions now live in the destination. */
const LEGACY_SESSIONS_FILE = "sessions.json";
/** Decisions are written to the destination this long after the last change. */
const SAVE_DELAY_MS = 300;

/** Application phase. */
export type Phase = "setup" | "scanning" | "scanned" | "review" | "summary";

export type { EarlierStatus } from "./decisions";
export { COMPARE_MAX } from "./useCompare";
export type { CopyStatus, MediaTab } from "./useReviewData";

/** Everything the views read and do. The parts with their own hook are
 * described there. */
interface AppState extends DecisionActions, LabelActions, CompareActions, CopyActions {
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
  unreadable: Unread[];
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
  /** Keep the current photo, reject the other `frames` of its burst whatever
   * they were, and go to the photo after them. One undo step. */
  keepOnlyCurrent: (frames: number[], opts: { includeArw: boolean; newName: string }) => void;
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
  /** Jump to a specific clip index. */
  goToVideo: (index: number) => void;

  /** Back to the single-photo view, optionally at a given photo. */
  showSingle: (index?: number) => void;

  /** Copy everything kept from Done; `copyStage` is "done" at the end, unless
   * the user went back to the review meanwhile. With hashes, only those (the
   * failed ones again). */
  finish: (only?: readonly string[]) => Promise<void>;
  /** Decisions saved (or given up) and no copy running, so the app may restart
   * for an update. */
  mayRestart: () => Promise<boolean>;
  /** Cancel was clicked and the job hasn't stopped yet. */
  cancelling: boolean;
  /** Photos from earlier sessions, shown only in their grid filters. */
  earlier: Record<string, EarlierStatus>;
  /** Photos in the review, without the earlier ones. */
  reviewTotal: number;
  /** A photo's number among those in the review (0 for earlier ones). */
  photoNumber: (index: number) => number;
  /** Review progress couldn't be saved in the destination (offline, removed). */
  sessionError: string | null;
  /** Try saving review progress again now. */
  retrySave: () => Promise<boolean>;
  /** Undo the last change of photo or clip decisions. Returns the indices
   * put back, or null when there was nothing to undo. */
  undo: (media: MediaTab) => number[] | null;
  /** Undo whichever was last, of photos and clips. */
  undoLast: () => void;
}

/** Make these photos' previews in the background, in this order. */
function warm(photos: Photo[]) {
  void warmPreviews(
    photos.flatMap((p) => (p.hash && p.jpgPath ? [{ hash: p.hash, path: p.jpgPath }] : [])),
  ).catch((err) => console.error("Preview warm-up failed:", err));
}

const AppContext = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const { store, settings, update: updateSettings } = useSettings();
  // The close handler is registered once; it reads the latest texts here.
  const t = useT();
  const texts = useRef(t.screens);
  texts.current = t.screens;
  const [legacySessions, setLegacySessions] = useState<Store | null>(null);
  const review = useReviewData();
  const { decisions, decisionsRef, videoDecisions, videoDecisionsRef, reviewedRef, videoReviewedRef } = review;
  const { labelsRef, earlier, earlierRef, copyStateRef, isLocked, isHidden } = review;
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
  const [unreadable, setUnreadable] = useState<Unread[]>([]);
  const [shootPhotos, setShootPhotos] = useState<Photo[]>([]);
  const [filteredOut, setFilteredOut] = useState(0);
  const [filteredOutVideos, setFilteredOutVideos] = useState(0);
  const [duplicates, setDuplicates] = useState(0);
  const [sharedWith, setSharedWith] = useState(0);

  const [reviewIndex, setReviewIndex] = useState(0);
  /** The scan result the decisions were set up for (`photos` of that scan). */
  const [reviewed, setReviewed] = useState<Photo[] | null>(null);

  const [mediaTab, setMediaTab] = useState<MediaTab>("photos");
  const [videoIndex, setVideoIndex] = useState(0);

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

  const edits = useDecisions({
    review,
    photos,
    videos,
    defaultArw: settings.defaultArw,
    inDone: phase === "summary",
    save: saveSession,
    rememberName,
  });
  const labelling = useLabels({
    review,
    photos,
    commit: edits.commit,
    save: (delta, soon) => {
      saver.changeEvent(delta);
      if (soon) saveSession();
      else void flushSession();
    },
  });
  const compare = useCompare({ reviewIndex, onFinished: afterCompare });
  const copy = useCopy({
    review,
    photos,
    videos,
    dest: saver.dest,
    blocked: () => scanWaits.current,
    flush: flushSession,
    saveSoon: saveSession,
    setCancelling,
    onCopied: edits.dropFinal,
  });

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
      copying: copy.isRunning,
      askStopCopy: () => {
        const { message, quit, keepCopying } = texts.current.quit;
        return askFirst(message, quit, keepCopying);
      },
      // Stop cleanly so no half-written file stays behind, but don't hang
      // the quit on a slow disk.
      stopCopy: async () => {
        copy.stopCopy();
        await Promise.race([copy.ended(), new Promise((r) => setTimeout(r, WAIT_MS))]);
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
    if (starting.current || copy.isRunning() || !picked) return;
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
    copy.reset();
    review.setEarlier({});
    review.setDrafts({});
    edits.forgetChanges();
    setVideos([]);

    // Step 1: recursive scan and pairing (photos + video clips).
    setScanStage("scan");
    const unlistenScan = await onScanProgress(setScanProgress);
    let found: Photo[];
    let foundVideos: Video[];
    let bad: Unread[];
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
      const event = eventOf(ev);
      // Decisions this destination still didn't get stay in the review.
      const unsaved = again ? saver.unsaved() : null;
      const now = unsaved ? withUnsaved(saved, unsaved) : saved;
      reviewedRef.current = { ...now.photos };
      videoReviewedRef.current = { ...now.videos };
      setNames([...now.names].sort((a, b) => a.localeCompare(b)));
      review.setLabels(now.labels);
      labelling.setEvent(unsaved ? patchedEvent(event, unsaved.event) : event);
      // Labels are compared, the rest of the event is queued.
      saver.open(destDir, saved, { ...unsaved?.event, labels: {} });
      setDestDir(destDir);
      setSessionError(null);
      if (unsaved) void flushSession();

      const sorted = sortPhotos(found, photoIndex, now.photos);
      const clips = sortClips(foundVideos, videoIndex, now.videos);
      const { listed } = sorted;
      setUnreadable([...bad, ...sorted.bad, ...clips.bad]);
      setDuplicates(sorted.dupes + clips.dupes);
      setShootPhotos(listed);
      setFilteredOut(sorted.skipped);
      review.setEarlier(sorted.earlier);
      setPhotos(listed);
      // Start on previews right away: the scan report reads their clipping
      // stats, and review opens on ready pictures.
      warm(listed.filter((p) => !sorted.earlier[p.hash!]));
      setFilteredOutVideos(clips.skipped);
      setVideos(clips.remaining);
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
    review.setPhotoDecisions(seeded);
    setReviewIndex(start);

    // Generate every preview in the background, starting where review starts.
    const order = [...photos.slice(start), ...photos.slice(0, start)].filter((p) => !isHidden(p.hash));
    warm(order);
    // Only photos from earlier sessions: they are in the grid's filters.
    compare.show(photos.length > 0 && reviewTotal === 0 ? "grid" : "single");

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
    review.setClipDecisions(seededV);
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
    copy.leaveDone();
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

  /** Copy what is kept and show it in Done. */
  async function finish(only?: readonly string[]) {
    if (scanWaits.current) return;
    showDone();
    await copy.finish(only);
  }

  function undoLast() {
    undo(edits.lastChanged());
  }

  function undo(media: MediaTab): number[] | null {
    const back = edits.takeBack(media);
    if (!back) return null;
    const { indices, at, inDone } = back;
    // Undone in Done: back to where the decision was taken, unless that was
    // Done itself.
    if (phase === "summary" && inDone) return indices;
    const fromDone = phase === "summary";
    if (fromDone) {
      setMediaTab(media);
      compare.setMode("single");
      openReview();
    }
    if (media === "videos") {
      setVideoIndex(indices[0]);
    } else if (fromDone || compare.app.reviewMode !== "grid") {
      // Back to the photo, unless it went back among the earlier rejects.
      const back = at === undefined ? indices : [at, ...indices];
      const shown = back.find((i) => !isHidden(photos[i]?.hash));
      if (shown !== undefined) setReviewIndex(shown);
    }
    return indices;
  }

  function keepOnlyCurrent(frames: number[], opts: Attrs) {
    if (edits.keepOnly(reviewIndex, frames, opts)) advanceFrom(Math.max(reviewIndex, ...frames));
  }

  function decideCurrent(
    kind: DecisionKind,
    opts: { includeArw: boolean; newName: string },
  ) {
    edits.app.decideAt(reviewIndex, kind, opts);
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
    edits.decideClip(videoIndex, kind, opts.newName);
    if (videoIndex + 1 < videos.length) setVideoIndex(videoIndex + 1);
    else openDone(true);
  }

  function videoPrev() {
    setVideoIndex((i) => Math.max(0, i - 1));
  }

  function goToVideo(index: number) {
    setVideoIndex(Math.max(0, Math.min(index, videos.length - 1)));
  }

  /** On from the photos just compared, to the next undecided one. */
  function afterCompare(set: number[]) {
    const from = set.length ? Math.max(...set) + 1 : reviewIndex;
    let idx = from;
    while (idx < photos.length && (decisions[idx] || isHidden(photos[idx]?.hash))) idx++;
    if (idx < photos.length) setReviewIndex(idx);
    else {
      setReviewIndex(lastShown());
      openDone(true);
    }
  }

  function showSingle(index?: number) {
    if (index !== undefined) goToReview(index);
    compare.show("single");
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

  const value: AppState = {
    ...edits.app,
    ...labelling.app,
    ...compare.app,
    ...copy.app,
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
    keepOnlyCurrent,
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
    goToVideo,
    showSingle,
    finish,
    mayRestart,
    cancelling,
    sessionError,
    retrySave: flushSession,
    earlier,
    reviewTotal,
    photoNumber: (i: number) => numbers[i] ?? 0,
    undo,
    undoLast,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppState(): AppState {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useAppState must be used within <AppProvider>");
  return ctx;
}
