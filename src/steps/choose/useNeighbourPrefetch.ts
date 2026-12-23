import { useEffect } from "react";
import { previewFrames, thumbFrames } from "../../lib/frames";
import { assetUrl, getPreview, requestPreviews, type PreviewInfo } from "../../lib/previews";
import type { Photo } from "../../types/photo";

/** Photos ahead of / behind the current one that get previews generated and
 * decoded in advance, so moving through them is a redraw, not a load. */
const PREFETCH_AHEAD = 6;
const PREFETCH_BEHIND = 3;

/**
 * Keep the photo at `index` and its neighbours ready: previews generated (the
 * current one first, on its own, so it never waits for the rest) and decoded
 * into the frame cache.
 */
export function useNeighbourPrefetch(photos: Photo[], index: number) {
  useEffect(() => {
    let cancelled = false;
    const req = (p?: Photo) => (p?.hash && p.jpgPath ? [{ hash: p.hash, path: p.jpgPath }] : []);
    const around: Photo[] = [];
    for (let d = 1; d <= PREFETCH_AHEAD; d++) if (photos[index + d]) around.push(photos[index + d]);
    for (let d = 1; d <= PREFETCH_BEHIND; d++) if (photos[index - d]) around.push(photos[index - d]);

    const decode = (list: Photo[]) => {
      if (cancelled) return;
      const infos = list.map((p) => getPreview(p?.hash)).filter((i): i is PreviewInfo => !!i);
      thumbFrames.prefetch(infos.map((i) => assetUrl(i.thumb)));
      previewFrames.prefetch(infos.map((i) => assetUrl(i.preview)));
    };
    void (async () => {
      await requestPreviews(req(photos[index]));
      decode([photos[index]]);
      await requestPreviews(around.flatMap(req));
      decode(around);
    })();
    return () => {
      cancelled = true;
    };
  }, [photos, index]);
}
