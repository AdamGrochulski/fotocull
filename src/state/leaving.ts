/** Leaving a review (closing the window, a new scan) without losing decisions
 * that aren't in the destination yet. */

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

/** A question that can't be shown counts as yes: the app must always close. */
async function agreed(ask: () => Promise<boolean>): Promise<boolean> {
  try {
    return await ask();
  } catch (err) {
    console.error("Cannot ask before leaving:", err);
    return true;
  }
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
 * always close it. */
export async function mayQuit(steps: QuitSteps): Promise<boolean> {
  if (steps.copying()) {
    if (!(await agreed(steps.askStopCopy))) return false;
    await steps.stopCopy();
  }
  return (await steps.save()) || agreed(steps.askLose);
}
