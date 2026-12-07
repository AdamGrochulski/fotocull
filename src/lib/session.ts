import { invoke } from "@tauri-apps/api/core";
import type { DecisionKind } from "../types/review";

/** A decision as kept in the session (per photo or clip hash). */
export type StoredDecision = { kind: DecisionKind; includeArw: boolean; newName: string };
export type DecisionMap = Record<string, StoredDecision>;

/** Every computer's decisions for one destination, merged (latest wins). */
export interface SessionView {
  photos: DecisionMap;
  videos: DecisionMap;
  names: string[];
  /** Other computers that have used this destination. */
  otherComputers: number;
}

/** Changes since the last save; `null` clears a decision on every computer. */
export interface SessionDelta {
  photos: Record<string, StoredDecision | null>;
  videos: Record<string, StoredDecision | null>;
  names: string[];
}

/** The per-destination record versions before 1.4 kept in the app's store. */
export interface LegacyRecord {
  reviewed: DecisionMap;
  videosReviewed?: DecisionMap;
  names?: string[];
}

/** Open a destination's session (`.fotocull/sessions-*.json`). The legacy
 * record is imported once, the first time this computer opens it. */
export async function sessionOpen(
  destDir: string,
  legacy: LegacyRecord | null,
): Promise<SessionView> {
  return invoke<SessionView>("session_open", { destDir, legacy });
}

/** Save changes to this computer's session file in the destination. */
export async function sessionPut(destDir: string, delta: SessionDelta): Promise<void> {
  await invoke("session_put", { destDir, delta });
}

function same(a: StoredDecision | undefined, b: StoredDecision | undefined): boolean {
  if (!a || !b) return a === b;
  return a.kind === b.kind && a.includeArw === b.includeArw && a.newName === b.newName;
}

/** What changed from `saved` to `now`, per hash: the new decision or `null`. */
export function diffDecisions(
  saved: DecisionMap,
  now: DecisionMap,
): Record<string, StoredDecision | null> {
  const out: Record<string, StoredDecision | null> = {};
  for (const [hash, d] of Object.entries(now)) {
    if (!same(saved[hash], d)) out[hash] = d;
  }
  for (const hash of Object.keys(saved)) {
    if (!(hash in now)) out[hash] = null;
  }
  return out;
}

export function isEmptyDelta(d: SessionDelta): boolean {
  return (
    Object.keys(d.photos).length === 0 &&
    Object.keys(d.videos).length === 0 &&
    d.names.length === 0
  );
}
