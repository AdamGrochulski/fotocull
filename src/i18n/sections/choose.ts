import type { Shape } from "../plural";

/** Step 2: single view, compare, grid, videos. */
export const en = {
  step: "Choose",
  /** Beside the step: photos and clips without a decision. */
  left: (n: number) => `${n} left`,
};

export const pl: Shape<typeof en> = {
  step: "Wybór",
  left: (n) => `zostało ${n}`,
};
