import { useEffect, useRef, useState } from "react";
import { useAppState } from "../../state/appStore";
import { attrsFor, type Attrs } from "../../state/decisions";
import { useSettings } from "../../state/settings";

const same = (a: Attrs, b: Attrs) => a.newName === b.newName && a.includeArw === b.includeArw;

/**
 * The name and RAW choice of a photo. For a decided photo a change is part of
 * its decision at once (and can be undone). For an undecided one it is a draft,
 * and never decides anything.
 *
 * With `burstOf` (the single view) moving forward inside a burst carries both
 * along to the next frame. Carried and left as they were, they are no choice
 * made for that frame, so they stay out of its draft.
 */
export function usePhotoAttrs(index: number, burstOf?: number[]) {
  const { photos, decisions, draftFor, keepDraft, changeAttrs } = useAppState();
  const { settings } = useSettings();
  const photo = photos[index];
  const decision = decisions[index];
  const draft = draftFor(photo?.hash);
  const hasRaw = !!photo?.arwPath;

  const [carry, setCarry] = useState<{ index: number; attrs: Attrs } | null>(null);
  const carried = carry?.index === index ? carry.attrs : null;
  const attrs = !decision && !draft && carried ? carried : attrsFor(decision, draft, hasRaw, settings.defaultArw);

  /** The photo shown last, as it was left. */
  const last = useRef<{ index: number; attrs: Attrs; hasRaw: boolean } | null>(null);
  useEffect(() => {
    const from = last.current;
    const next =
      burstOf &&
      settings.carryInBurst &&
      !decision &&
      !draft &&
      from &&
      index > from.index &&
      burstOf[index] === burstOf[from.index]
        ? {
            newName: from.attrs.newName,
            // A frame without a RAW says nothing about this one's.
            includeArw: hasRaw && from.hasRaw ? from.attrs.includeArw : attrs.includeArw,
          }
        : null;
    setCarry(next && !same(next, attrs) ? { index, attrs: next } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);
  useEffect(() => {
    last.current = { index, attrs, hasRaw };
  });

  function change(patch: Partial<Attrs>) {
    const next = { ...attrs, ...patch };
    if (same(next, attrs)) return;
    if (decision) return changeAttrs("photos", index, next);
    if (carried && same(next, carried)) return keepDraft("photos", index, null);
    keepDraft("photos", index, next);
    // Changed back to what a fresh photo has, there is no draft to hide it.
    if (same(next, attrsFor(undefined, undefined, hasRaw, settings.defaultArw))) setCarry(null);
  }

  return {
    attrs,
    change,
    /** Name or RAW choice came from the previous frame of the burst. */
    carried: !!carried && same(carried, attrs),
    dropCarried: () => change({ newName: "", includeArw: settings.defaultArw && hasRaw }),
  };
}
