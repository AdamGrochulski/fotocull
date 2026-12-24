import { useMemo, useRef } from "react";
import { DEFAULT_RATIO } from "../lib/rows";
import { getPreview, usePreviewsVersion } from "../lib/previews";
import type { Photo } from "../types/photo";

/** Width / height of a photo as shown: from its preview, or before that a
 * 3:2 frame turned as its EXIF says. */
export function photoRatio(p: Photo): number {
  const info = getPreview(p.hash);
  if (info && info.width > 0 && info.height > 0) return info.width / info.height;
  return (p.meta?.orientation ?? 1) >= 5 ? 1 / DEFAULT_RATIO : DEFAULT_RATIO;
}

/** The proportions of all photos, by index. The same array until one differs,
 * so previews arriving in the background seldom move anything. */
export function usePhotoRatios(photos: readonly Photo[]): readonly number[] {
  const version = usePreviewsVersion();
  const last = useRef<number[]>([]);
  return useMemo(() => {
    const next = photos.map(photoRatio);
    if (next.length !== last.current.length || next.some((r, i) => r !== last.current[i])) last.current = next;
    return last.current;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photos, version]);
}
