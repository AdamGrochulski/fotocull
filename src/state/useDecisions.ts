import { useCallback, useRef, useState } from "react";
import { sanitizeName } from "../lib/names";
import type { Photo } from "../types/photo";
import type { Decision, DecisionKind } from "../types/review";
import type { Video } from "../types/video";
import {
  applyChanges,
  attrsFor,
  canRevert,
  pushUndo,
  revert,
  type Attrs,
  type Change,
  type UndoEntry,
} from "./decisions";
import { rawForAllChange } from "./rawForAll";
import type { MediaTab, ReviewData } from "./useReviewData";

/** What the app can do to decisions, names and ARW choices. */
export interface DecisionActions {
  /** Record a decision for a specific photo without advancing (compare mode). */
  decideAt: (
    index: number,
    kind: DecisionKind,
    opts: { includeArw: boolean; newName: string },
  ) => void;
  /** Change the name and ARW choice of a decided photo or clip; its verdict stays. */
  changeAttrs: (media: MediaTab, index: number, attrs: Attrs) => void;
  /** Take back the decision of a clip (it stays where it is, and so does its
   * name). */
  clearVideoAt: (index: number) => void;
  /** Decide several photos at once (grid selection); `null` clears them. */
  decideMany: (indices: number[], kind: DecisionKind | null) => void;
  /** Bring photos rejected earlier back into the review (undecided or decided). */
  restorePhotos: (indices: number[], kind: DecisionKind | null) => void;
  /** Queue the ARW of photos copied without it (or unqueue); Copy adds it. */
  toggleAddRaw: (indices: number[]) => void;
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
}

/**
 * Decisions of the review, with the drafts of what isn't decided and undo.
 * Changes `review`; moving through the photos is left to the caller.
 */
export function useDecisions({
  review,
  photos,
  videos,
  defaultArw,
  inDone,
  save,
  rememberName,
}: {
  review: ReviewData;
  photos: Photo[];
  videos: Video[];
  /** Fresh photos get their ARW. */
  defaultArw: boolean;
  /** Done is open. */
  inDone: boolean;
  /** Called after every change. */
  save: () => void;
  /** Offer an accepted rename target from now on. */
  rememberName: (kind: DecisionKind, name: string) => void;
}) {
  const { decisionsRef, earlierRef, copyStateRef, drafts, draftsRef, setDrafts } = review;
  const { isCopied, isLocked, stateOf, setStateOf } = review;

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

  function forgetChanges() {
    setUndo("photos", []);
    setUndo("videos", []);
    rawByAll.current = new Set();
  }

  /** After a copy: what is copied is final, so changes with nothing left to take
   * back go. */
  function dropFinal() {
    for (const media of ["photos", "videos"] as const) {
      const labels = stateOf(media).labels;
      setUndo(media, undoStack.current[media].filter((e) => canRevert(labels, e, isCopied)));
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
    undoNotes.current.set(entry, { seq: ++undoSeq.current, inDone, byAll: rawByAll.current });
    if (media === "photos") rawChosen(before, state.decisions, entry.items.map((s) => s.index));
    setStateOf(media, state);
    setUndo(media, pushUndo(undoStack.current[media], entry));
    save();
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

  /** The last change that can be taken back now. One of photos being copied
   * waits: the copy may fail. */
  function lastChange(media: MediaTab): UndoEntry | undefined {
    const { labels } = stateOf(media);
    const stack = undoStack.current[media];
    let i = stack.length - 1;
    while (i >= 0 && !canRevert(labels, stack[i], isCopied)) i--;
    return stack[i];
  }

  /** Where the last change was made, of photos and clips. */
  function lastChanged(): MediaTab {
    const seq = (media: MediaTab) => {
      const last = lastChange(media);
      return last ? (undoNotes.current.get(last)?.seq ?? 0) : -1;
    };
    return seq("videos") > seq("photos") ? "videos" : "photos";
  }

  /** Undo the last change. Returns the photos or clips put back, the photo it
   * was made at if that was noted, and whether it was made in Done. */
  function takeBack(media: MediaTab): { indices: number[]; at?: number; inDone: boolean } | null {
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
    save();
    return { indices, at: entry.at, inDone: !!note?.inDone };
  }

  const draftFor = useCallback((hash: string | undefined) => (hash ? drafts[hash] : undefined), [drafts]);

  function itemsOf(media: MediaTab): readonly { hash?: string }[] {
    return media === "photos" ? photos : videos;
  }

  /** These as a draft, or null when they are a fresh item's: nothing to keep. */
  function draftOf(media: MediaTab, i: number, { includeArw, newName }: Attrs): Attrs | null {
    const fresh = media === "photos" && defaultArw && !!photos[i]?.arwPath;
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
    return attrsFor(decisionsRef.current[i], draftsRef.current[p?.hash ?? ""], !!p?.arwPath, defaultArw);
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

  /** Keep photo `at` and reject the other `frames`. False: it is locked. */
  function keepOnly(at: number, frames: number[], opts: Attrs): boolean {
    const hash = photos[at]?.hash;
    if (isLocked(hash)) return false;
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
    return true;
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

  function decideClip(index: number, kind: DecisionKind, name: string) {
    const hash = videos[index]?.hash;
    if (isLocked(hash)) return;
    const newName = sanitizeName(name);
    commit("videos", [{ index, hash, decision: { kind, includeArw: false, newName } }]);
    rememberName(kind, newName);
  }

  function clearVideoAt(index: number) {
    if (isLocked(videos[index]?.hash)) return;
    commit("videos", [cleared("videos", index)]);
  }

  const app: DecisionActions = {
    decideAt,
    changeAttrs,
    clearVideoAt,
    decideMany,
    restorePhotos,
    toggleAddRaw,
    undoDepth,
    draftFor,
    keepDraft,
    toggleArwMany,
    rawForAll,
    renameMany,
  };
  return { app, commit, keepOnly, decideClip, takeBack, lastChanged, forgetChanges, dropFinal };
}
