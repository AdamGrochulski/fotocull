import type { Phase } from "../state/appStore";

/** The three steps of the app. */
export type Step = "card" | "choose" | "done";

export const STEPS: readonly Step[] = ["card", "choose", "done"];

/** The step a phase belongs to. */
export function stepOf(phase: Phase): Step {
  if (phase === "review") return "choose";
  if (phase === "summary") return "done";
  return "card";
}

/** Whether a step can be opened now. Choose and Done need a finished scan that
 * found something. */
export function canOpen(step: Step, phase: Phase, found: number): boolean {
  if (step === "card") return true;
  return found > 0 && phase !== "setup" && phase !== "scanning";
}
