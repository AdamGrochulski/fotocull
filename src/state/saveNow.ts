import { savedWithin } from "./leaving";

/** Saves decisions from outside the store: when the store itself went down,
 * its last state can still be saved. */
let save: () => Promise<boolean> = () => Promise.resolve(true);

/** The store says how. It isn't taken back when the store goes away. */
export function saveWith(fn: () => Promise<boolean>) {
  save = fn;
}

/** Save now. False when that failed or took longer than `ms`. */
export function saveNow(ms = 3000): Promise<boolean> {
  return savedWithin(save(), ms);
}
