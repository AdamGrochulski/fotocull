import type { LabelOverrides } from "../lib/event";
import { applyPatch } from "../lib/labels";
import type { DecisionMap, StoredDecision } from "../lib/session";
import type { Decision } from "../types/review";

/** Photos from earlier sessions: rejected then, copied (listed for their
 * labels), or copied without the ARW that is on the card. */
export type EarlierStatus = "rejected" | "copied" | "noRaw";

/** The ARW choice and new name of one photo or clip. */
export type Attrs = Pick<Decision, "includeArw" | "newName">;

/** One media list's decisions, as the review shows them and the session keeps them. */
export interface DecisionState {
  /** Aligned to the media list by index; undefined = not decided. */
  decisions: (Decision | undefined)[];
  /** Earlier-session status per hash (photos only). */
  earlier: Record<string, EarlierStatus>;
  /** What this destination's session keeps, per hash. */
  reviewed: DecisionMap;
  /** Name and ARW choice given to undecided photos, per hash (not saved). */
  drafts: Record<string, Attrs>;
  /** Labels set or taken off by hand, per hash (the event file keeps them). */
  labels: Record<string, LabelOverrides>;
}

/** Label changes for one photo: per category on, off, or `null` back to
 * automatic. */
export type LabelPatch = Record<string, boolean | null>;

/** A new decision for one item. `earlier: null` takes it out of its earlier
 * group (a restored reject); left out, the group stays as it is. `draft`
 * sets (or with null drops) what an undecided item will be decided with. */
export interface Change {
  index: number;
  hash: string | undefined;
  decision: Decision | undefined;
  earlier?: EarlierStatus | null;
  draft?: Attrs | null;
  labels?: LabelPatch;
}

/** One item as it was before a change. */
interface Snapshot {
  index: number;
  hash: string | undefined;
  decision: Decision | undefined;
  earlier: EarlierStatus | undefined;
  reviewed: StoredDecision | undefined;
  draft: Attrs | undefined;
  labels: LabelOverrides | undefined;
}

/** What one action changed, so undo can put it back as it was. */
export interface UndoEntry {
  items: Snapshot[];
  /** The photo undo goes back to, when not one of the items' choosing. */
  at?: number;
}

export const UNDO_MAX = 500;

function sameAttrs(a: Attrs | undefined, b: Attrs | undefined): boolean {
  if (!a || !b) return a === b;
  return a.includeArw === b.includeArw && a.newName === b.newName;
}

function sameDecision(a: Decision | undefined, b: Decision | undefined): boolean {
  return a?.kind === b?.kind && sameAttrs(a, b);
}

function sameLabels(a: LabelOverrides | undefined, b: LabelOverrides | undefined): boolean {
  const ka = Object.keys(a ?? {});
  return ka.length === Object.keys(b ?? {}).length && ka.every((k) => a![k] === b?.[k]);
}

/** Apply decisions. Returns the new state and the undo entry for it (null
 * when nothing changed, e.g. accepting a photo that is already accepted). */
export function applyChanges(
  state: DecisionState,
  changes: Change[],
): { state: DecisionState; entry: UndoEntry | null } {
  const decisions = state.decisions.slice();
  const earlier = { ...state.earlier };
  const reviewed = { ...state.reviewed };
  const drafts = { ...state.drafts };
  const labels = { ...state.labels };
  const items: Snapshot[] = [];

  for (const c of changes) {
    const before: Snapshot = {
      index: c.index,
      hash: c.hash,
      decision: decisions[c.index],
      earlier: c.hash ? earlier[c.hash] : undefined,
      reviewed: c.hash ? reviewed[c.hash] : undefined,
      draft: c.hash ? drafts[c.hash] : undefined,
      labels: c.hash ? labels[c.hash] : undefined,
    };
    const nextEarlier = c.earlier === undefined ? before.earlier : (c.earlier ?? undefined);
    // A decision carries its own name and ARW choice: no draft beside it.
    const nextDraft = c.decision || !c.hash ? undefined : c.draft === undefined ? before.draft : (c.draft ?? undefined);
    const nextLabels = c.labels && c.hash ? applyPatch(before.labels, c.labels) : before.labels;
    if (
      sameDecision(before.decision, c.decision) &&
      nextEarlier === before.earlier &&
      sameAttrs(nextDraft, before.draft) &&
      sameLabels(nextLabels, before.labels)
    ) {
      continue;
    }
    items.push(before);

    decisions[c.index] = c.decision ? { ...c.decision } : undefined;
    if (!c.hash) continue;
    if (nextLabels) labels[c.hash] = nextLabels;
    else delete labels[c.hash];
    if (nextDraft) drafts[c.hash] = { ...nextDraft };
    else delete drafts[c.hash];
    if (nextEarlier) earlier[c.hash] = nextEarlier;
    else delete earlier[c.hash];
    if (c.decision) {
      const { kind, includeArw, newName } = c.decision;
      reviewed[c.hash] = { kind, includeArw, newName };
    } else if (nextEarlier !== "rejected") {
      // Undecided: the session forgets it (on every computer).
      delete reviewed[c.hash];
    }
  }

  return {
    state: { decisions, earlier, reviewed, drafts, labels },
    entry: items.length ? { items } : null,
  };
}

/** Whether `revert` would change anything: not every item is locked, or labels
 * can go back. */
export function canRevert(
  labels: DecisionState["labels"],
  entry: UndoEntry,
  locked: (hash: string | undefined) => boolean,
): boolean {
  return entry.items.some((s) => !locked(s.hash) || (!!s.hash && !sameLabels(labels[s.hash], s.labels)));
}

/** Put back what an undo entry recorded. Items for which `locked` is true
 * (copied meanwhile) keep their decision; their labels still go back. */
export function revert(
  state: DecisionState,
  entry: UndoEntry,
  locked: (hash: string | undefined) => boolean = () => false,
): { state: DecisionState; indices: number[] } {
  const decisions = state.decisions.slice();
  const earlier = { ...state.earlier };
  const reviewed = { ...state.reviewed };
  const drafts = { ...state.drafts };
  const labels = { ...state.labels };
  const indices: number[] = [];
  // Backwards, so an item changed twice in one entry ends as it first was.
  for (const s of [...entry.items].reverse()) {
    if (s.hash && !sameLabels(labels[s.hash], s.labels)) {
      if (s.labels) labels[s.hash] = s.labels;
      else delete labels[s.hash];
      if (!indices.includes(s.index)) indices.push(s.index);
    }
    if (locked(s.hash)) continue;
    decisions[s.index] = s.decision;
    if (s.hash) {
      if (s.earlier) earlier[s.hash] = s.earlier;
      else delete earlier[s.hash];
      if (s.reviewed) reviewed[s.hash] = s.reviewed;
      else delete reviewed[s.hash];
      if (s.draft) drafts[s.hash] = s.draft;
      else delete drafts[s.hash];
    }
    if (!indices.includes(s.index)) indices.push(s.index);
  }
  indices.sort((a, b) => a - b);
  return { state: { decisions, earlier, reviewed, drafts, labels }, indices };
}

export function pushUndo(stack: UndoEntry[], entry: UndoEntry): UndoEntry[] {
  const next = [...stack, entry];
  return next.length > UNDO_MAX ? next.slice(next.length - UNDO_MAX) : next;
}

/** Several photos named alike are copied as "Ania", "Ania_1", "Ania_2"...
 * (when nothing by those names is in the destination yet). */
export function namePreview(name: string, count: number, max = 3): string {
  const shown = Array.from({ length: Math.min(count, max) }, (_, i) => (i === 0 ? name : `${name}_${i}`));
  return shown.join(", ") + (count > max ? ", …" : "");
}

/** The ARW choice and name a photo shows: its decision, else what was typed
 * without deciding, else the defaults. */
export function attrsFor(
  decision: Decision | undefined,
  draft: Attrs | undefined,
  hasArw: boolean,
  defaultArw: boolean,
): Attrs {
  return {
    includeArw: decision?.includeArw ?? draft?.includeArw ?? (defaultArw && hasArw),
    newName: decision?.newName ?? draft?.newName ?? "",
  };
}
