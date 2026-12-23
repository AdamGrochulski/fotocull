/** Saves decisions from outside the store: when the store itself went down,
 * its last state can still be saved. */
let save: () => Promise<unknown> = () => Promise.resolve();

/** The store says how. It isn't taken back when the store goes away. */
export function saveWith(fn: () => Promise<unknown>) {
  save = fn;
}

/** Save now; gives up waiting after `timeoutMs`. */
export async function saveNow(timeoutMs = 3000): Promise<void> {
  await Promise.race([save(), new Promise((r) => setTimeout(r, timeoutMs))]).catch(() => {});
}
