import type { DecisionMap, StoredDecision } from "../lib/session";
import type { Decision } from "../types/review";

/** Photos from earlier sessions: rejected then, or copied without their ARW. */
export type EarlierStatus = "rejected" | "noRaw";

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
}

/** A new decision for one item. `earlier: null` takes it out of its earlier
 * group (a restored reject); left out, the group stays as it is. */
export interface Change {
  index: number;
  hash: string | undefined;
  decision: Decision | undefined;
  earlier?: EarlierStatus | null;
}

/** One item as it was before a change. */
interface Snapshot {
  index: number;
  hash: string | undefined;
  decision: Decision | undefined;
  earlier: EarlierStatus | undefined;
  reviewed: StoredDecision | undefined;
}

/** What one action changed, so undo can put it back as it was. */
export interface UndoEntry {
  items: Snapshot[];
}

export const UNDO_MAX = 500;

function sameDecision(a: Decision | undefined, b: Decision | undefined): boolean {
  if (!a || !b) return a === b;
  return a.kind === b.kind && a.includeArw === b.includeArw && a.newName === b.newName;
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
  const items: Snapshot[] = [];

  for (const c of changes) {
    const before: Snapshot = {
      index: c.index,
      hash: c.hash,
      decision: decisions[c.index],
      earlier: c.hash ? earlier[c.hash] : undefined,
      reviewed: c.hash ? reviewed[c.hash] : undefined,
    };
    const nextEarlier = c.earlier === undefined ? before.earlier : (c.earlier ?? undefined);
    if (sameDecision(before.decision, c.decision) && nextEarlier === before.earlier) continue;
    items.push(before);

    decisions[c.index] = c.decision ? { ...c.decision } : undefined;
    if (!c.hash) continue;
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
    state: { decisions, earlier, reviewed },
    entry: items.length ? { items } : null,
  };
}

/** Put back what an undo entry recorded. Items for which `locked` is true
 * (copied meanwhile) keep their current state. */
export function revert(
  state: DecisionState,
  entry: UndoEntry,
  locked: (hash: string | undefined) => boolean = () => false,
): { state: DecisionState; indices: number[] } {
  const decisions = state.decisions.slice();
  const earlier = { ...state.earlier };
  const reviewed = { ...state.reviewed };
  const indices: number[] = [];
  // Backwards, so an item changed twice in one entry ends as it first was.
  for (const s of [...entry.items].reverse()) {
    if (locked(s.hash)) continue;
    decisions[s.index] = s.decision;
    if (s.hash) {
      if (s.earlier) earlier[s.hash] = s.earlier;
      else delete earlier[s.hash];
      if (s.reviewed) reviewed[s.hash] = s.reviewed;
      else delete reviewed[s.hash];
    }
    if (!indices.includes(s.index)) indices.push(s.index);
  }
  indices.sort((a, b) => a - b);
  return { state: { decisions, earlier, reviewed }, indices };
}

export function pushUndo(stack: UndoEntry[], entry: UndoEntry): UndoEntry[] {
  const next = [...stack, entry];
  return next.length > UNDO_MAX ? next.slice(next.length - UNDO_MAX) : next;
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
