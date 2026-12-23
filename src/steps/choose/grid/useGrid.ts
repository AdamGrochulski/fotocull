import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { correctedMs, lectureSlots, type OrderedCategory } from "../../../lib/labels";
import { agendaDay } from "../../../lib/templates";
import { requestPreviews } from "../../../lib/previews";
import { useAppState } from "../../../state/appStore";
import { useSettings } from "../../../state/settings";
import { useBursts } from "../../../state/useBursts";
import { usePhotoRatios } from "../../../state/usePhotoRatios";
import type { Photo } from "../../../types/photo";
import type { PhotoRowsHandle } from "../../../ui/PhotoRows";
import {
  abilitiesOf,
  buildItems,
  EARLIER_FILTERS,
  inCategory,
  passes,
  positions,
  statusOf,
  tileFor,
  type CategoryFilter,
  type EarlierFilter,
  type Filter,
  type Item,
} from "./model";
import { partsByLecture, partsByTime, sectionsOf } from "./sections";
import { NONE, ranged, selectedOf, toggled, type Marked } from "./selection";

/** The view as it was left, for coming back from one photo or another step.
 * A new scan starts afresh; so does the app. */
const memory: {
  photos: Photo[] | null;
  filter: Filter;
  category: CategoryFilter;
  unfolded: ReadonlySet<number>;
  place: { current: number | null };
} = { photos: null, filter: "all", category: "any", unfolded: new Set(), place: { current: null } };

function remembered(photos: Photo[]) {
  if (memory.photos !== photos) {
    Object.assign(memory, {
      photos,
      filter: "all",
      category: "any",
      unfolded: new Set(),
      place: { current: null },
    });
  }
  return memory;
}

export type PickMode = "only" | "toggle" | "range";

/** Everything the grid shows and what changes it: the filters, the tiles
 * under their headings, the current photo and the selection. The current photo
 * is the store's, so it is the same one in the single view. */
export function useGrid() {
  const app = useAppState();
  const { photos, decisions, copyState, earlier, photoLabels, groupSuggested, categoryList, event, reviewIndex } = app;
  const { goToReview, photoNumber } = app;
  const { settings, updateView } = useSettings();
  const before = remembered(photos);

  const [filter, setFilter] = useState(before.filter);
  const [category, setCategory] = useState(before.category);
  const [unfolded, setUnfolded] = useState(before.unfolded);
  useEffect(() => void Object.assign(memory, { filter, category, unfolded }), [filter, category, unfolded]);

  const categories = useMemo(() => new Map(categoryList.map((c) => [c.id, c])), [categoryList]);
  const statuses = useMemo(
    () => photos.map((p) => (p.hash ? statusOf(copyState[p.hash], earlier[p.hash]) : undefined)),
    [photos, copyState, earlier],
  );

  // --- numbers beside the filters ---
  const counts = useMemo(() => {
    const c = { undecided: 0, kept: 0, rejected: 0, copied: 0, rejectedEarlier: 0, noRaw: 0 };
    photos.forEach((_, i) => {
      for (const f of EARLIER_FILTERS) if (passes(undefined, statuses[i], f, false)) c[f]++;
      if (photoNumber(i) === 0) return;
      const d = decisions[i]?.kind;
      c[d === "accept" ? "kept" : d === "reject" ? "rejected" : "undecided"]++;
    });
    return c;
    // photoNumber changes with `earlier` only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photos, decisions, statuses]);
  const categoryCounts = useMemo(() => {
    const byId = new Map<string, number>();
    let none = 0;
    for (const list of photoLabels) {
      if (!list.length) none++;
      for (const l of list) byId.set(l.id, (byId.get(l.id) ?? 0) + 1);
    }
    return { byId, none };
  }, [photoLabels]);
  const suggestedCount = useMemo(() => groupSuggested.filter(Boolean).length, [groupSuggested]);

  // A filter that can't be chosen any more (its last photo was restored, its
  // category deleted, every suggestion answered) falls back to all.
  const gone = (EARLIER_FILTERS as readonly Filter[]).includes(filter) && counts[filter as EarlierFilter] === 0;
  const categoryGone =
    (typeof category === "object" && !categories.has(category.id)) || (category === "suggested" && suggestedCount === 0);
  useEffect(() => {
    if (gone) setFilter("all");
    if (categoryGone) setCategory("any");
  }, [gone, categoryGone]);

  // --- tiles ---
  const { groups } = useBursts();
  const stack = settings.view.gridStack;
  const items = useMemo(
    () =>
      buildItems(
        groups,
        (i) =>
          passes(decisions[i], statuses[i], filter, category !== "any") &&
          inCategory(photoLabels[i], !!groupSuggested[i], category),
        stack,
        unfolded,
      ),
    [groups, decisions, statuses, filter, category, photoLabels, groupSuggested, stack, unfolded],
  );
  const posOf = useMemo(() => positions(items), [items]);

  // --- headings ---
  const times = useMemo(() => photos.map((p) => correctedMs(p.meta, event.clocks)), [photos, event.clocks]);
  const slots = useMemo(() => lectureSlots(event.categories, agendaDay(event.info)), [event.categories, event.info]);
  const byLecture = slots.length > 0 && settings.view.gridLectures;
  const gap = settings.view.gridBlocks;
  const parts = useMemo(
    () =>
      byLecture
        ? partsByLecture(times, photoLabels, categoryList, slots)
        : gap > 0
          ? partsByTime(times, gap)
          : null,
    [byLecture, times, photoLabels, categoryList, slots, gap],
  );
  const sections = useMemo(() => sectionsOf(items, parts), [items, parts]);
  /** The tiles as they are drawn: by position. */
  const shown = useMemo(() => sections.flatMap((s) => s.items), [sections]);
  const drawnAt = useMemo(() => (parts ? positions(shown) : posOf), [parts, shown, posOf]);

  // --- current photo and selection ---
  const at = tileFor(shown, drawnAt, reviewIndex);
  const item: Item | undefined = shown[at];
  const current = item && (item.frames.includes(reviewIndex) ? reviewIndex : item.index);
  // Filtered out: the photo that took over is the current one everywhere.
  useEffect(() => {
    if (current !== undefined && current !== reviewIndex) goToReview(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, reviewIndex]);

  const [marked, setMarked] = useState<Marked>(NONE);
  const anchor = useRef(reviewIndex);
  const selected = useMemo(() => selectedOf(marked, shown), [marked, shown]);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  /** What the keys and buttons act on. */
  const targets = selected.length > 0 ? selected : (item?.frames ?? []);

  function pick(pos: number, mode: PickMode) {
    const to = shown[pos];
    if (!to) return;
    if (mode === "range") setMarked(ranged(shown, drawnAt.get(anchor.current) ?? at, pos));
    else {
      setMarked(mode === "toggle" ? toggled(marked, shown, at, pos) : NONE);
      anchor.current = to.index;
    }
    picked.current = to.index;
    goToReview(to.index);
  }

  /** Mark exactly these photos (a heading's, or all) without moving more than
   * needed. */
  function mark(list: readonly number[]) {
    if (list.length === 0) return;
    setMarked(new Set(list));
    if (current === undefined || !list.includes(current)) goToReview((picked.current = list[0]));
    anchor.current = list[0];
  }

  const rows = useRef<PhotoRowsHandle>(null);
  // The session line leads anywhere: scroll there. A photo picked here is in
  // sight already, and must stay under the pointer for a double click.
  const picked = useRef(reviewIndex);
  useEffect(() => {
    if (picked.current !== reviewIndex && at >= 0) rows.current?.scrollTo(at);
    picked.current = reviewIndex;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewIndex]);
  function show(next: { filter?: Filter; category?: CategoryFilter }) {
    // Marks on photos that are hidden now must not come back later.
    setMarked(new Set(selected));
    if (next.filter) setFilter(next.filter);
    if (next.category) setCategory(next.category);
  }
  // Another filter or other headings: the current photo stays in sight.
  const arranged = useRef<unknown[]>([]);
  useLayoutEffect(() => {
    const now = [filter, category, parts === null, byLecture, gap, stack];
    if (arranged.current.length > 0 && now.some((v, i) => v !== arranged.current[i])) rows.current?.scrollTo(at);
    arranged.current = now;
  }, [filter, category, parts, byLecture, gap, stack, at]);

  function toggleBurst(first: number) {
    setUnfolded((prev) => {
      const next = new Set(prev);
      if (!next.delete(first)) next.add(first);
      return next;
    });
  }

  /** Take back the last change and show what it was about. */
  function undo() {
    const back = app.undo("photos");
    if (!back) return;
    setMarked(back.length > 1 ? new Set(back) : NONE);
    anchor.current = back[0];
    if (current === undefined || !back.includes(current)) goToReview(back[0]);
    revealing.current = true;
  }
  const revealing = useRef(false);
  useEffect(() => {
    if (!revealing.current) return;
    revealing.current = false;
    // Only a burst's own frames: it is the current tile, no need to mark it.
    if (selected.every((i) => item?.frames.includes(i))) setMarked(NONE);
    if (at >= 0) rows.current?.scrollTo(at);
  });

  return {
    app,
    settings,
    updateView,
    filter: gone ? "all" : filter,
    category,
    show,
    counts,
    categories: categories as ReadonlyMap<string, OrderedCategory>,
    categoryCounts,
    suggestedCount,
    statuses,
    hasLectures: slots.length > 0,
    byLecture,
    stack,
    sections,
    parts,
    items: shown,
    at,
    item,
    /** The current photo: one of the current tile's frames. */
    current,
    selected,
    selectedSet: selectedSet as Marked,
    unselect: () => setMarked(NONE),
    targets,
    can: abilitiesOf(targets, statuses),
    pick,
    mark,
    toggleBurst,
    undo,
    rows: rows as RefObject<PhotoRowsHandle | null>,
    place: before.place,
  };
}

export type GridState = ReturnType<typeof useGrid>;

/** Proportions of the tiles, and their previews ahead of the rest. */
export function usePictures(photos: Photo[]) {
  const ratios = usePhotoRatios(photos);
  const ratio = useCallback((it: Item) => ratios[it.index], [ratios]);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // After a pause, so that rows scrolled past are never asked for.
  const onVisible = useCallback(
    (seen: Item[]) => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        void requestPreviews(
          seen.flatMap(({ index }) => {
            const p = photos[index];
            return p?.hash && p.jpgPath ? [{ hash: p.hash, path: p.jpgPath }] : [];
          }),
        );
      }, 60);
    },
    [photos],
  );
  return { ratio, onVisible };
}
