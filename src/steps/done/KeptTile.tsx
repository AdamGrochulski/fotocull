import type { KeyboardEvent, Ref } from "react";
import { assetUrl, previewMissing, usePreview, usePreviewError } from "../../lib/previews";
import { useT } from "../../i18n";
import { Icon } from "../../components/Icon";
import type { Photo } from "../../types/photo";
import type { Video } from "../../types/video";

/** A kept photo or clip, by its place in the app's list. */
export interface KeptItem {
  media: "photos" | "videos";
  index: number;
}

export function KeptTile({
  media,
  name,
  raw,
  error,
  focusRef,
  onOpen,
  ...button
}: {
  media: Photo | Video;
  /** Its new name, if it got one. */
  name?: string;
  /** The RAW is copied too. */
  raw?: boolean;
  /** Why it couldn't be copied. */
  error?: string;
  focusRef: Ref<HTMLButtonElement>;
  onOpen: () => void;
  tabIndex: number;
  onKeyDown: (e: KeyboardEvent) => void;
  onFocus: () => void;
}) {
  const t = useT().done;
  const title = [
    name ? t.renamed(name, media.baseName) : media.baseName,
    raw && "RAW",
    error && `${t.failedTile}: ${error}`,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <button
      type="button"
      className={`kept-tile ${error ? "is-failed" : ""}`}
      ref={focusRef}
      title={title}
      aria-label={t.open(title)}
      onClick={onOpen}
      {...button}
    >
      {"path" in media ? (
        <span className="kept-tile__text">
          <Icon name="video" />
          <span>{name || media.baseName}</span>
        </span>
      ) : (
        <Picture photo={media} name={name || media.baseName} />
      )}
    </button>
  );
}

function Picture({ photo, name }: { photo: Photo; name: string }) {
  const t = useT().done;
  const preview = usePreview(photo.hash);
  const failed = usePreviewError(photo.hash);
  if (preview) {
    return (
      <img
        src={assetUrl(preview.thumb)}
        alt=""
        draggable={false}
        decoding="async"
        onError={() => previewMissing(photo.hash, photo.jpgPath)}
      />
    );
  }
  if (photo.jpgPath && !failed) return null; // on its way
  return (
    <span className="kept-tile__text">
      <span>{name}</span>
      <span>{photo.jpgPath ? t.noPreview : t.rawOnly}</span>
    </span>
  );
}
