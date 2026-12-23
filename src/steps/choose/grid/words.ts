import { useMemo } from "react";
import { useT } from "../../../i18n";
import { VERY_SLOW_SHUTTER_S } from "../../../lib/report";
import { useAppState } from "../../../state/appStore";
import type { Photo } from "../../../types/photo";
import { labelsOf, statusOf, type Item, type Share, type Status } from "./model";

/** Aperture, shutter, ISO and focal length, as many as are known. */
export function exposureParts(photo: Photo | undefined, slow: string): string[] {
  const m = photo?.meta;
  if (!m) return [];
  const parts = [m.aperture, m.shutter, m.iso && `ISO ${m.iso}`, m.focalLength];
  if ((m.exposureS ?? 0) > VERY_SLOW_SHUTTER_S * 1.001) parts.push(slow);
  return parts.filter((p) => !!p) as string[];
}

export const exposureText = (photo: Photo | undefined, slow: string) => exposureParts(photo, slow).join(", ");

/** A photo or burst in words, for the pointer and the screen reader: what the
 * tile itself shows only in colour or not at all. */
export function usePhotoWords(): (item: Item, share: Share) => string {
  const t = useT();
  const app = useAppState();
  const { photos, decisions, photoLabels, categoryList, copyState, earlier, photoNumber, draftFor } = app;
  return useMemo(() => {
    const tp = t.grid.photo;
    const names = new Map(categoryList.map((c) => [c.id, c.name]));
    return (item, share) => {
      const photo = photos[item.index];
      if (!photo) return "";
      const n = photoNumber(item.index);
      const d = decisions[item.index];
      const attrs = d ?? draftFor(photo.hash);
      const status = photo.hash ? statusOf(copyState[photo.hash], earlier[photo.hash]) : undefined;
      const { burst } = item;
      const folded = item.frames.length > 1;
      return [
        (n ? `${n}. ` : "") + (attrs?.newName ? `${attrs.newName} (${photo.baseName})` : photo.baseName),
        folded ? tp.burst(item.frames.length) : burst && tp.nth(burst.nth, burst.size),
        status
          ? statusWord(status, !!d, tp)
          : share.keep === share.of
            ? tp.kept
            : share.reject === share.of
              ? tp.rejected
              : share.keep > 0 && tp.keptOf(share.keep, share.of),
        attrs?.includeArw && photo.arwPath && d?.kind !== "reject" && !status && tp.raw,
        ...labelsOf(item.frames, photoLabels).map((l) => names.get(l.id)),
        exposureText(photo, tp.slow),
      ]
        .filter(Boolean)
        .join(", ");
    };
    // photoNumber and draftFor follow the decisions and earlier sessions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, photos, decisions, photoLabels, categoryList, copyState, earlier]);
}

type PhotoTexts = ReturnType<typeof useT>["grid"]["photo"];

export function statusWord(status: Status, queued: boolean, tp: PhotoTexts): string {
  if (status === "copying") return tp.copying;
  if (status === "copied") return tp.copied;
  if (status === "rejected") return tp.rejectedEarlier;
  return queued ? tp.rawQueued : tp.noRaw;
}
