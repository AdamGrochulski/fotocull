import { useEffect, useMemo } from "react";
import { Icon } from "../../components/Icon";
import { assetUrl, previewMissing, requestPreviews, usePreview, usePreviewError } from "../../lib/previews";
import type { Photo } from "../../types/photo";
import { spread } from "./summary";

/** Photos in the strip. */
export const PEEK = 6;

/** A few photos from the whole card. The room for them is there from the
 * start, so nothing moves when they arrive. */
export function Peek({ photos }: { photos: Photo[] }) {
  const picked = useMemo(() => spread(photos.filter((p) => p.jpgPath && p.hash), PEEK), [photos]);
  useEffect(() => {
    void requestPreviews(picked.map((p) => ({ hash: p.hash!, path: p.jpgPath! })));
  }, [picked]);
  if (picked.length === 0) return null;
  return (
    <div className="card-peek" aria-hidden>
      {picked.map((p) => (
        <Slot key={p.hash} photo={p} />
      ))}
    </div>
  );
}

function Slot({ photo }: { photo: Photo }) {
  const info = usePreview(photo.hash);
  const error = usePreviewError(photo.hash);
  return (
    <span className="card-peek__slot">
      {info ? (
        <img src={assetUrl(info.thumb)} alt="" onError={() => previewMissing(photo.hash, photo.jpgPath)} />
      ) : (
        error && <Icon name="photo" />
      )}
    </span>
  );
}
