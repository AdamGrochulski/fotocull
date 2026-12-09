import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { LabelOverrides } from "./event";
import type { Label } from "./labels";

/** A face's box as a share of the upright picture: x, y, width, height. */
export type FaceBox = [number, number, number, number];

/** The built-in category the face count suggests. */
export const GROUP_ID = "group";

export interface FaceRequest {
  hash: string;
  /** The JPG on the card; none for a photo only in the archive. */
  path?: string;
}

export interface FacesFound {
  hash: string;
  boxes: FaceBox[];
}

export interface FacesProgress {
  jobId: string;
  done: number;
  total: number;
}

export interface FacesReport {
  counted: number;
  failed: number;
  cancelled: boolean;
}

export async function detectFaces(jobId: string, items: FaceRequest[]): Promise<FacesReport> {
  return invoke<FacesReport>("detect_faces", { jobId, items });
}

export function onFacesFound(cb: (found: FacesFound[]) => void): Promise<UnlistenFn> {
  return listen<FacesFound[]>("faces://found", (e) => cb(e.payload));
}

export function onFacesProgress(cb: (p: FacesProgress) => void): Promise<UnlistenFn> {
  return listen<FacesProgress>("faces://progress", (e) => cb(e.payload));
}

/** Whether to suggest "Group" for a photo: enough faces, not in the group
 * already, and not turned down (a group label taken off counts as that). */
export function suggestsGroup(
  faces: number | undefined,
  manual: LabelOverrides | undefined,
  labels: Label[] | undefined,
  from: number,
): boolean {
  if (faces === undefined || faces < from) return false;
  if (manual?.[GROUP_ID] === false) return false;
  return !(labels ?? []).some((l) => l.id === GROUP_ID);
}

/** The most faces on one photo: a floor for the number of people there, as
 * far as the photos show them facing the camera. */
export interface PeopleEstimate {
  count: number;
  /** The photo with that many. */
  hash: string;
  /** Photos with a face count, of those asked about. */
  counted: number;
}

export function estimatePeople(
  hashes: Iterable<string>,
  facesOf: (hash: string) => number | undefined,
): PeopleEstimate | undefined {
  let best: PeopleEstimate | undefined;
  let counted = 0;
  for (const hash of hashes) {
    const n = facesOf(hash);
    if (n === undefined) continue;
    counted++;
    if (!best || n > best.count) best = { count: n, hash, counted: 0 };
  }
  return best && best.count > 0 ? { ...best, counted } : undefined;
}
