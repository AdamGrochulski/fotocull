/** Leaving a review (closing the window, a new scan) without losing decisions
 * that aren't in the destination yet. */

/** Whatever waits for a save, or for a copy to stop, gives up after this. */
export const WAIT_MS = 3000;

/** Whether `save` succeeded within `ms`; a failed or stuck one did not. */
export function savedWithin(save: Promise<boolean>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    const done = (ok: boolean) => {
      clearTimeout(timer);
      resolve(ok);
    };
    save.then(done, () => done(false));
  });
}

/** Save until nothing is left (decisions can be made while a save runs), within
 * `ms` in all. False when something is still unsaved. */
export async function saveAll(
  save: () => Promise<boolean>,
  unsaved: () => boolean,
  ms: number,
): Promise<boolean> {
  let late = false;
  const all = async () => {
    do {
      if (!(await save())) return false;
    } while (unsaved() && !late);
    return !unsaved();
  };
  const ok = await savedWithin(all(), ms);
  late = true;
  return ok;
}

/** The answer to a question, or `otherwise` when it can't be shown. */
async function agreed(ask: () => Promise<boolean>, otherwise: boolean): Promise<boolean> {
  try {
    return await ask();
  } catch (err) {
    console.error("Cannot ask before leaving:", err);
    return otherwise;
  }
}

/** Whether a scan may start. Into the same destination decisions are carried
 * over, saved or not; into another one unsaved ones are lost, so ask. */
export async function mayScan(steps: {
  sameDest: boolean;
  save: () => Promise<boolean>;
  askLose: () => Promise<boolean>;
}): Promise<boolean> {
  return steps.sameDest || (await steps.save()) || agreed(steps.askLose, false);
}

export interface QuitSteps {
  /** A copy is running now. */
  copying: () => boolean;
  /** Ask whether to stop the copy and quit. */
  askStopCopy: () => Promise<boolean>;
  /** Stop the copy (gives up waiting after a while). */
  stopCopy: () => Promise<void>;
  /** Save decisions; false when some are still unsaved. */
  save: () => Promise<boolean>;
  /** Ask whether to quit and lose the unsaved decisions. */
  askLose: () => Promise<boolean>;
}

/** Whether the window may close. Every "no" keeps it open; two "yes" at most
 * always close it, and so does a question that can't be shown. */
export async function mayQuit(steps: QuitSteps): Promise<boolean> {
  if (steps.copying()) {
    if (!(await agreed(steps.askStopCopy, true))) return false;
    await steps.stopCopy();
  }
  return (await steps.save()) || agreed(steps.askLose, true);
}
