import { useRef, useState } from "react";
import type { LabelOverrides } from "../lib/event";
import type { StoredDecision } from "../lib/session";
import type { Decision } from "../types/review";
import type { Attrs, DecisionState, EarlierStatus } from "./decisions";

/** Which media the review screen is showing. */
export type MediaTab = "photos" | "videos";

/** A copied item, or one being copied right now. */
export type CopyStatus = "copying" | "copied";

/** State with its latest value in a ref too. */
function useLatest<T>(initial: T) {
  const [value, setValue] = useState(initial);
  const ref = useRef(initial);
  function set(next: T) {
    ref.current = next;
    setValue(next);
  }
  return [value, ref, set] as const;
}

/**
 * What the review knows about its photos and clips. Every change builds on the
 * latest value in the refs, not on the one drawn, so decisions made while a
 * copy runs (or several in one event) are never lost to a stale snapshot.
 */
export function useReviewData() {
  /** Aligned to the photos and to the clips. */
  const [decisions, decisionsRef, setPhotoDecisions] = useLatest<(Decision | undefined)[]>([]);
  const [videoDecisions, videoDecisionsRef, setClipDecisions] = useLatest<(Decision | undefined)[]>([]);
  /** Reviewed hashes for the destination being worked on (accept/reject). */
  const reviewedRef = useRef<Record<string, StoredDecision>>({});
  const videoReviewedRef = useRef<Record<string, StoredDecision>>({});
  /** Labels set by hand, per photo hash. */
  const [labels, labelsRef, setLabels] = useLatest<Record<string, LabelOverrides>>({});
  /** Per hash: name and ARW choice of photos and clips without a decision. */
  const [drafts, draftsRef, setDrafts] = useLatest<Record<string, Attrs>>({});
  /** Locks decisions. */
  const [copyState, copyStateRef, setCopyState] = useLatest<Record<string, CopyStatus>>({});
  const [earlier, earlierRef, setEarlier] = useLatest<Record<string, EarlierStatus>>({});

  /** Being copied or copied this session: the decision stays as it is. */
  function isCopied(hash: string | undefined): boolean {
    return !!hash && !!copyStateRef.current[hash];
  }

  /** Copying, copied, or from an earlier session: not decided like the rest. */
  function isLocked(hash: string | undefined): boolean {
    return !!hash && (!!copyStateRef.current[hash] || !!earlierRef.current[hash]);
  }

  /** Not shown in single view: copied this session, or from an earlier one. */
  function isHidden(hash: string | undefined): boolean {
    return !!hash && (copyStateRef.current[hash] === "copied" || !!earlierRef.current[hash]);
  }

  function stateOf(media: MediaTab): DecisionState {
    return media === "photos"
      ? {
          decisions: decisionsRef.current,
          earlier: earlierRef.current,
          reviewed: reviewedRef.current,
          drafts: draftsRef.current,
          labels: labelsRef.current,
        }
      : {
          decisions: videoDecisionsRef.current,
          earlier: {},
          reviewed: videoReviewedRef.current,
          drafts: draftsRef.current,
          labels: {},
        };
  }

  function setStateOf(media: MediaTab, state: DecisionState) {
    setDrafts(state.drafts);
    if (media === "photos") {
      setPhotoDecisions(state.decisions);
      setEarlier(state.earlier);
      reviewedRef.current = state.reviewed;
      setLabels(state.labels);
    } else {
      setClipDecisions(state.decisions);
      videoReviewedRef.current = state.reviewed;
    }
  }

  return {
    decisions,
    decisionsRef,
    setPhotoDecisions,
    videoDecisions,
    videoDecisionsRef,
    setClipDecisions,
    reviewedRef,
    videoReviewedRef,
    labels,
    labelsRef,
    setLabels,
    drafts,
    draftsRef,
    setDrafts,
    copyState,
    copyStateRef,
    setCopyState,
    earlier,
    earlierRef,
    setEarlier,
    isCopied,
    isLocked,
    isHidden,
    stateOf,
    setStateOf,
  };
}

export type ReviewData = ReturnType<typeof useReviewData>;
