import { useMemo } from "react";
import { burstGroups } from "../lib/bursts";
import { useAppState } from "./appStore";
import { useSettings } from "./settings";

/** The bursts of the photos under review (gap from the settings), and for
 * each photo the number of its burst. */
export function useBursts(): { groups: number[][]; burstOf: number[] } {
  const { photos } = useAppState();
  const { settings } = useSettings();
  const gapMs = settings.burstGapSec * 1000;
  return useMemo(() => {
    const groups = burstGroups(photos, gapMs);
    const burstOf: number[] = [];
    groups.forEach((g, k) => g.forEach((i) => (burstOf[i] = k)));
    return { groups, burstOf };
  }, [photos, gapMs]);
}
