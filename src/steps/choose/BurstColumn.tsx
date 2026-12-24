import { memo, useEffect, useRef } from "react";
import { Icon } from "../../components/Icon";
import { useT } from "../../i18n";
import { assetUrl, previewMissing, requestPreviews, usePreview } from "../../lib/previews";
import { photoRatio } from "../../state/usePhotoRatios";
import type { DecisionKind } from "../../types/review";
import type { Photo } from "../../types/photo";
import "./BurstColumn.css";

/** Previews of the column wait for a pause: the neighbours come first. */
const REQUEST_DELAY_MS = 60;

/**
 * Small pictures of a few photos in the right column: the frames of a burst,
 * or those to choose from for comparing.
 */
export const Frames = memo(function Frames({
  title,
  photos,
  frames,
  current,
  kinds,
  picked,
  onFrame,
}: {
  title: string;
  photos: Photo[];
  /** Indexes into `photos`. */
  frames: readonly number[];
  current: number;
  /** The decision of each frame, one letter each ("k", "x", "-"), so the
   * same decisions are the same prop. */
  kinds: string;
  /** Choosing: the chosen ones. A click toggles instead of going there. */
  picked?: readonly number[];
  onFrame: (index: number) => void;
}) {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void requestPreviews(
        frames.flatMap((i) => {
          const p = photos[i];
          return p?.hash && p.jpgPath ? [{ hash: p.hash, path: p.jpgPath }] : [];
        }),
      );
    }, REQUEST_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [photos, frames]);
  return (
    <section className="frames" aria-label={title}>
      <h2>{title}</h2>
      <div className="frames__list">
        {frames.map((i, k) => (
          <FrameTile
            key={i}
            photo={photos[i]}
            number={k + 1}
            current={i === current}
            kind={kinds[k] === "k" ? "accept" : kinds[k] === "x" ? "reject" : undefined}
            picked={picked && picked.includes(i)}
            index={i}
            onFrame={onFrame}
          />
        ))}
      </div>
    </section>
  );
});

const FrameTile = memo(function FrameTile({
  photo,
  number,
  current,
  kind,
  picked,
  index,
  onFrame,
}: {
  photo: Photo;
  number: number;
  current: boolean;
  kind: DecisionKind | undefined;
  picked?: boolean;
  index: number;
  onFrame: (index: number) => void;
}) {
  const t = useT().choose.burst;
  const preview = usePreview(photo.hash);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (current) button.current?.scrollIntoView({ block: "nearest" });
  }, [current]);
  const ratio = photoRatio(photo);
  return (
    <button
      ref={button}
      type="button"
      className={`frame ${ratio < 1 ? "is-narrow" : ""} ${kind ? `is-${kind}` : ""}`}
      style={{ aspectRatio: String(ratio) }}
      aria-current={current || undefined}
      aria-pressed={picked}
      aria-label={t.frame(number, photo.baseName, kind)}
      title={photo.baseName}
      onClick={() => onFrame(index)}
    >
      {preview ? (
        <img
          src={assetUrl(preview.thumb)}
          alt=""
          draggable={false}
          loading="lazy"
          decoding="async" // the photo itself doesn't wait for it
          onError={() => previewMissing(photo.hash, photo.jpgPath)}
        />
      ) : (
        !photo.jpgPath && <span className="frame__none">RAW</span>
      )}
      <span className="frame__number">{number}</span>
      {picked && (
        <span className="frame__picked">
          <Icon name="check" />
        </span>
      )}
    </button>
  );
});
