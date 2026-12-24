import {
  diffLabels,
  eventPut,
  isEmptyEventDelta,
  mergeEventDeltas,
  patched,
  patchedLabels,
  type EventDelta,
  type LabelOverrides,
} from "../lib/event";
import { diffDecisions, isEmptyDelta, sessionPut, type DecisionMap, type SessionDelta } from "../lib/session";

/** What a review holds that belongs in the destination. */
export interface Progress {
  photos: DecisionMap;
  videos: DecisionMap;
  /** Names for autocomplete. */
  names: string[];
  /** Labels set by hand, per photo hash. */
  labels: Record<string, LabelOverrides>;
}

/** What the destination doesn't have yet. */
export interface Unsaved {
  session: SessionDelta;
  event: EventDelta;
}

/** One destination's review: what it holds and what is on the way there. */
interface Review {
  dest: string | null;
  saved: Progress;
  /** Event changes not sent yet, and the ones being sent (labels aside). */
  event: EventDelta;
  sending: EventDelta;
  /** The last save; saves run one after another. */
  last: Promise<unknown>;
  /** The destination is being read again: no save may start. */
  stopped: boolean;
}

function review(dest: string | null, saved: Progress, event: EventDelta): Review {
  return { dest, saved, event, sending: {}, last: Promise.resolve(), stopped: false };
}

/** Saves review progress to the destination of the running review. `current`
 * gives the latest values, `report` gets the outcome of each save. A save
 * still going when another review opens ends on its own: it can't touch the
 * new one, and the new one's saves don't wait for it. */
export function progressSaver(current: () => Progress, report: (error: string | null) => void) {
  let open = review(null, { photos: {}, videos: {}, names: [], labels: {} }, {});

  function unsavedIn({ saved, sending, event }: Review, now: Progress): Unsaved {
    const names = new Set(saved.names);
    return {
      session: {
        photos: diffDecisions(saved.photos, now.photos),
        videos: diffDecisions(saved.videos, now.videos),
        names: now.names.filter((n) => !names.has(n)),
      },
      event: { ...mergeEventDeltas(sending, event), labels: diffLabels(saved.labels, now.labels) },
    };
  }

  async function save(mine: Review): Promise<boolean> {
    // The values of a review left meanwhile are gone.
    if (mine !== open) return false;
    if (!mine.dest) return true;
    const { photos, videos, names, labels } = current();
    const now = { photos: { ...photos }, videos: { ...videos }, names: [...names], labels: { ...labels } };
    const { session, event } = unsavedIn(mine, now);
    if (isEmptyDelta(session) && isEmptyEventDelta(event)) {
      // What failed before was undone since: nothing is missing any more.
      report(null);
      return true;
    }
    if (mine.stopped) return false;
    try {
      if (!isEmptyDelta(session)) {
        await sessionPut(mine.dest, session);
        mine.saved = { ...now, labels: mine.saved.labels };
      }
      if (!isEmptyEventDelta(event)) {
        mine.sending = mine.event;
        mine.event = {};
        try {
          await eventPut(mine.dest, { ...mine.sending, labels: event.labels });
          mine.saved = { ...mine.saved, labels: now.labels };
        } catch (err) {
          // Changes made meanwhile are newer than the ones that failed.
          mine.event = mergeEventDeltas(mine.sending, mine.event);
          throw err;
        } finally {
          mine.sending = {};
        }
      }
      if (mine === open) report(null);
      return true;
    } catch (err) {
      // Kept in memory; the next decision or "Try again" saves it.
      console.error("Failed to save review progress:", err);
      if (mine === open) report(String(err));
      return false;
    }
  }

  return {
    /** The running review's destination. */
    dest: () => open.dest,
    /** Start on another review: `saved` is what its destination holds. */
    open(dest: string, saved: Progress, event: EventDelta = {}) {
      open = review(dest, saved, event);
    },
    /** Read what the running review's destination holds now, for another review
     * of it. Saves stop first and the one on its way ends, so that every change
     * is either in what is read or in `unsaved` after it, also one undone while
     * it was being saved. They stay stopped until `open` or `resume`. */
    async reread<T>(read: () => Promise<T>): Promise<T> {
      const mine = open;
      mine.stopped = true;
      await mine.last;
      return read();
    },
    /** Let the running review save again, when no other one was opened. */
    resume() {
      open.stopped = false;
    },
    /** Queue event changes (labels are found by comparing). */
    changeEvent(delta: EventDelta) {
      open.event = mergeEventDeltas(open.event, delta);
    },
    unsaved: (): Unsaved => unsavedIn(open, current()),
    hasUnsaved(): boolean {
      const { session, event } = unsavedIn(open, current());
      return !!open.dest && !(isEmptyDelta(session) && isEmptyEventDelta(event));
    },
    /** Save what changed since the last save; false when that failed. */
    save(): Promise<boolean> {
      const mine = open;
      const run = mine.last.then(() => save(mine));
      mine.last = run;
      return run;
    },
  };
}

/** What a destination holds, with changes it didn't get yet on top. */
export function withUnsaved(read: Progress, { session, event }: Unsaved): Progress {
  return {
    photos: patched(read.photos, session.photos),
    videos: patched(read.videos, session.videos),
    names: [...new Set([...read.names, ...session.names])],
    labels: patchedLabels(read.labels, event.labels),
  };
}
