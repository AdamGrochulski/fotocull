import { memo, type MouseEvent } from "react";
import { Icon } from "../../../components/Icon";
import { LabelBadges } from "../../../components/Labels";
import { useT } from "../../../i18n";
import type { Label, OrderedCategory } from "../../../lib/labels";
import { assetUrl, previewMissing, usePreview, usePreviewError } from "../../../lib/previews";
import { faceCount } from "../../../state/faces";
import type { Photo } from "../../../types/photo";
import { labelsOf, shareOf, type Decisions, type Filter, type Item, type Share, type Statuses } from "./model";
import "./Tile.css";

/** What all tiles are drawn from; the same object while only the current
 * photo or the selection changes, so the other tiles are left alone. */
export interface TileData {
  photos: Photo[];
  decisions: Decisions;
  statuses: Statuses;
  filter: Filter;
  photoLabels: readonly Label[][];
  suggested: readonly boolean[];
  categories: ReadonlyMap<string, OrderedCategory>;
  words: (item: Item, share: Share) => string;
  /** Whether a tile says this category: not when the heading or the filter
   * does already. */
  tellsLabel: (item: Item, l: Label) => boolean;
}

export interface TileActions {
  pick: (pos: number, e: MouseEvent) => void;
  open: (item: Item) => void;
  toggleBurst: (first: number) => void;
}

/** One photo or burst: the picture, and under it the decision. Everything
 * else about it is in the bottom bar, or here on hover. */
export const Tile = memo(function Tile({
  item,
  pos,
  data,
  actions,
  current,
  selected,
}: {
  item: Item;
  pos: number;
  data: TileData;
  actions: TileActions;
  current: boolean;
  selected: boolean;
}) {
  const t = useT().grid;
  const { photos, decisions, statuses, filter } = data;
  const photo = photos[item.index];
  const share = shareOf(item.frames, decisions, statuses);
  const about = data.words(item, share);
  const labels = labelsOf(item.frames, data.photoLabels).filter((l) => data.tellsLabel(item, l));
  const suggested = item.frames.filter((i) => data.suggested[i]);
  // Among photos still to choose, one that can't change any more says so.
  const done = filter === "all" && statuses[item.index] !== undefined;
  // Where all are rejected, dimming would only make them hard to see.
  const dim = share.reject === share.of && filter !== "rejected" && filter !== "rejectedEarlier";
  const burst = item.burst;
  const folded = item.frames.length > 1;
  return (
    <div
      className={["grid-tile", dim && "is-dim", current && "is-current", selected && "is-selected"].filter(Boolean).join(" ")}
      title={about}
    >
      <button
        type="button"
        className="grid-tile__photo"
        // The arrows move through the photos, Tab goes past them.
        tabIndex={-1}
        aria-label={selected ? `${about}, ${t.photo.selected}` : about}
        aria-current={current || undefined}
        onMouseDown={(e) => e.shiftKey && e.preventDefault()}
        onClick={(e) => actions.pick(pos, e)}
        onDoubleClick={(e) => !(e.shiftKey || e.ctrlKey || e.metaKey) && actions.open(item)}
      >
        <Picture photo={photo} />
      </button>
      {selected && (
        <span className="grid-tile__check">
          <Icon name="check" />
        </span>
      )}
      {labels.length + suggested.length > 0 && (
        <LabelBadges
          labels={labels}
          categories={data.categories as Map<string, OrderedCategory>}
          suggested={suggested.length ? Math.max(...suggested.map((i) => faceCount(photos[i]?.hash) ?? 0)) : undefined}
        />
      )}
      {done && (
        <span className="grid-tile__done">
          <Icon name="check" />
        </span>
      )}
      {burst && burst.nth === 1 && (
        <button
          type="button"
          className="grid-tile__burst"
          tabIndex={-1}
          aria-expanded={!folded}
          title={folded ? t.photo.burstOpen(burst.size) : t.photo.burstClose}
          aria-label={folded ? t.photo.burstOpen(burst.size) : t.photo.burstClose}
          onClick={() => actions.toggleBurst(burst.first)}
        >
          <Icon name={folded ? "stack" : "close"} />
          {folded && burst.size}
        </button>
      )}
      <DecisionLine share={share} />
    </div>
  );
});

function Picture({ photo }: { photo: Photo | undefined }) {
  const t = useT().grid.photo;
  const preview = usePreview(photo?.hash);
  const failed = usePreviewError(photo?.hash);
  if (preview) {
    return (
      <img
        src={assetUrl(preview.thumb)}
        alt=""
        draggable={false}
        decoding="async"
        onError={() => previewMissing(photo?.hash, photo?.jpgPath)}
      />
    );
  }
  if (!photo?.jpgPath) return <span className="grid-tile__none">{t.rawOnly}</span>;
  return failed ? <span className="grid-tile__none">{t.noPreview}</span> : null;
}

/** Green for kept, red for rejected, nothing for open; a burst decided
 * frame by frame shows how much of it is which. */
function DecisionLine({ share: { keep, reject, of } }: { share: Share }) {
  if (keep + reject === 0) return null;
  return (
    <span className="grid-tile__line" aria-hidden>
      {keep > 0 && <i className="is-keep" style={{ flexGrow: keep }} />}
      {reject > 0 && <i className="is-reject" style={{ flexGrow: reject }} />}
      {of > keep + reject && <i style={{ flexGrow: of - keep - reject }} />}
    </span>
  );
}
