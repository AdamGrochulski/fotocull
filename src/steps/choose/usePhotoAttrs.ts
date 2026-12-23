import { useEffect, useRef, useState } from "react";
import { useAppState } from "../../state/appStore";
import { attrsFor, type Attrs } from "../../state/decisions";
import { useSettings } from "../../state/settings";

const same = (a: Attrs, b: Attrs) => a.newName === b.newName && a.includeArw === b.includeArw;

/**
 * The name and RAW choice of a photo. For a decided photo a change is part of
 * its decision at once (and can be undone). For an undecided one it waits
 * here, stays as a draft when the photo is left, and never decides anything.
 *
 * With `burstOf` (the single view) moving forward inside a burst carries both
 * along to the next frame.
 */
export function usePhotoAttrs(index: number, burstOf?: number[]) {
  const { photos, decisions, draftFor, keepDraft, changeAttrs } = useAppState();
  const { settings } = useSettings();
  const photo = photos[index];
  const existing = decisions[index];
  const hasRaw = !!photo?.arwPath;
  const shown = () => attrsFor(existing, draftFor(photo?.hash), hasRaw, settings.defaultArw);

  const [attrs, setAttrs] = useState(shown);
  const latest = useRef(attrs);
  latest.current = attrs;
  const left = useRef<{ index: number; attrs: Attrs; hasRaw: boolean } | null>(null);
  const [carried, setCarried] = useState<Attrs | null>(null);

  // Another photo, or another decision for it (undo).
  useEffect(() => {
    let a = shown();
    const prev = left.current;
    let carry: Attrs | null = null;
    if (
      burstOf &&
      settings.carryInBurst &&
      !existing &&
      !draftFor(photo?.hash) &&
      prev &&
      index > prev.index &&
      burstOf[index] === burstOf[prev.index]
    ) {
      // A frame without a RAW says nothing about this one's.
      const c = {
        newName: prev.attrs.newName,
        includeArw: hasRaw && prev.hasRaw ? prev.attrs.includeArw : a.includeArw,
      };
      if (!same(c, a)) carry = c;
    }
    if (carry) a = carry;
    latest.current = a;
    setAttrs((was) => (same(was, a) ? was : a));
    setCarried(carry);
    return () => {
      const now = latest.current;
      left.current = { index, attrs: now, hasRaw };
      // Carried and left as it was: not a choice made for this photo.
      keepDraft(index, carry && same(now, carry) ? null : now);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, existing]);

  function change(patch: Partial<Attrs>) {
    const next = { ...latest.current, ...patch };
    if (same(next, latest.current)) return;
    if (existing) return changeAttrs("photos", index, next);
    latest.current = next;
    setAttrs(next);
  }

  return {
    attrs,
    change,
    /** Name or RAW choice came from the previous frame of the burst. */
    carried: !!carried && same(carried, attrs),
    dropCarried: () => {
      change({ newName: "", includeArw: settings.defaultArw && hasRaw });
      setCarried(null);
    },
  };
}
