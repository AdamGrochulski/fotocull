import type { KeyStyle } from "./settingsStore";

/** Keys of a decision and of moving, per key style. The first of each is the
 * one drawn on buttons and in menus. */
export interface DecideKeys {
  keep: string[];
  reject: string[];
  previous: string[];
  next: string[];
}

export const DECIDE_KEYS: Record<KeyStyle, DecideKeys> = {
  upDown: {
    keep: ["ArrowUp", "A", "Space"],
    reject: ["ArrowDown", "X", "Delete"],
    previous: ["ArrowLeft", "["],
    next: ["ArrowRight", "]"],
  },
  classic: {
    keep: ["ArrowRight", "A", "Space"],
    reject: ["ArrowLeft", "X", "Delete"],
    previous: ["["],
    next: ["]"],
  },
};
