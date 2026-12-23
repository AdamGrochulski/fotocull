import { useState } from "react";

/** Sub-mode within the review phase. */
export type ReviewMode = "single" | "grid" | "select" | "compare";

/** Max photos side by side in compare (current + 3 more). */
export const COMPARE_MAX = 4;

/** How photos are shown: one, all, or some side by side. */
export interface CompareActions {
  /** Single photo, selecting frames to compare, or the compare grid. */
  reviewMode: ReviewMode;
  /** Photo indices chosen for comparison (includes the anchor). */
  compareSet: number[];
  /** Where closing compare leads. */
  compareFrom: "single" | "grid";
  /** Show the grid of all photos. */
  showGrid: () => void;
  /** Open the compare grid for these photos directly (e.g. a burst). */
  compareIndices: (indices: number[]) => void;
  /** Begin picking frames to compare (seeds with the current photo, or with
   * these). */
  startCompareSelect: (seed?: number[]) => void;
  /** Add/remove a frame from the compare selection (capped at COMPARE_MAX). */
  toggleComparePick: (index: number) => void;
  /** Open the compare grid for the current selection. */
  openCompare: () => void;
  /** Leave selection/compare without advancing. */
  cancelCompare: () => void;
  /** Close the compare grid and advance to the next undecided frame. */
  finishCompare: () => void;
}

export function useCompare({
  reviewIndex,
  onFinished,
}: {
  reviewIndex: number;
  /** Comparing these ended, back in the single view. */
  onFinished: (compared: number[]) => void;
}) {
  const [reviewMode, setReviewMode] = useState<ReviewMode>("single");
  const [compareSet, setCompareSet] = useState<number[]>([]);
  const [compareFrom, setCompareFrom] = useState<"single" | "grid">("single");

  /** Show one photo or the grid, comparing nothing. */
  function show(mode: "single" | "grid") {
    setCompareSet([]);
    setReviewMode(mode);
  }

  function startCompareSelect(seed: number[] = [reviewIndex]) {
    setCompareSet(seed.slice(0, COMPARE_MAX));
    setReviewMode("select");
  }

  function toggleComparePick(index: number) {
    setCompareSet((prev) => {
      if (prev.includes(index)) return prev.filter((i) => i !== index);
      if (prev.length >= COMPARE_MAX) return prev; // capped
      return [...prev, index];
    });
  }

  function openCompare() {
    if (compareSet.length < 2) return;
    setCompareFrom("single");
    setReviewMode("compare");
  }

  function compareIndices(indices: number[]) {
    const picked = [...new Set(indices)].sort((a, b) => a - b).slice(0, COMPARE_MAX);
    if (picked.length < 2) return;
    setCompareFrom(reviewMode === "grid" ? "grid" : "single");
    setCompareSet(picked);
    setReviewMode("compare");
  }

  function cancelCompare() {
    setReviewMode(compareFrom);
    setCompareSet([]);
  }

  function finishCompare() {
    if (compareFrom === "grid") {
      // The grid shows every verdict already; just go back to it.
      setReviewMode("grid");
      setCompareSet([]);
      return;
    }
    setReviewMode("single");
    setCompareSet([]);
    onFinished(compareSet);
  }

  const app: CompareActions = {
    reviewMode,
    compareSet,
    compareFrom,
    showGrid: () => show("grid"),
    compareIndices,
    startCompareSelect,
    toggleComparePick,
    openCompare,
    cancelCompare,
    finishCompare,
  };
  return { app, show, setMode: setReviewMode };
}
