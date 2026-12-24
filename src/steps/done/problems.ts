/** Reasons people can do something about; anything else is shown as it came. */
export type Reason = "full" | "card" | "changed" | "taken" | "denied" | "damaged";

const REASONS: readonly [Reason, RegExp][] = [
  // 28 and 112 are the codes on Unix and Windows, where the text is translated.
  ["full", /No space left on device|os error 28\)|quota exceeded|^(?!.*Host is down).*os error 112\)/i],
  ["changed", /changed on the card since the scan/i],
  ["taken", /already exists with different content|is taken by another photo/i],
  ["damaged", /hash mismatch/i],
  // The files read in a copy are the card's; the destination's are created and written.
  ["card", /cannot open |read error in /i],
  ["denied", /Permission denied|os error 13\)|os error 5\)|read-only file system/i],
];

/** What an error of the copy means, from the backend's text. */
export function reasonOf(error: string): Reason | null {
  return REASONS.find(([, re]) => re.test(error))?.[0] ?? null;
}

/** What stops the whole copy, to say once above the list of files. */
export type Problem = "gone" | "full" | "card";

export function problemOf(errors: readonly string[], destGone: boolean): Problem | null {
  if (destGone || errors.some((e) => /Destination folder does not exist/i.test(e))) return "gone";
  const reasons = errors.map(reasonOf);
  if (reasons.includes("full")) return "full";
  return reasons.length > 0 && reasons.every((r) => r === "card") ? "card" : null;
}
