import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../i18n";
import { en as eventEn, pl as eventPl } from "../i18n/sections/event";
import { clampAdjust, normalizeAdjust, type Adjust } from "../lib/adjust";
import {
  patched,
  type Category,
  type Clock,
  type EventDelta,
  type EventInfo,
  type EventView,
  type LabelOverrides,
} from "../lib/event";
import { GROUP_ID, suggestsGroup } from "../lib/faces";
import {
  addCategories,
  autoCategory,
  correctedMs,
  effectiveLabels,
  lectureSlots,
  missingBuiltins,
  newCategoryId,
  orderCategories,
  resetAutoPatch,
  togglePatch,
  withBuiltins,
  type Label,
  type OrderedCategory,
} from "../lib/labels";
import { agendaDay, templateCategories, unusedFromOthers, type TemplateId } from "../lib/templates";
import type { Photo } from "../types/photo";
import type { Change, LabelPatch } from "./decisions";
import { countFaces, faceCount, stopCountingFaces, subscribeFaces } from "./faces";
import { useSettings } from "./settings";
import type { ReviewData } from "./useReviewData";

/** The event of the destination, and the labels of the photos. */
export interface LabelActions {
  /** The destination's event: its date, categories (built-ins included) and
   * camera clock offsets. */
  event: EventSetup;
  /** The categories in list order; the first nine have keys. */
  categoryList: OrderedCategory[];
  /** Change the event's categories, date, clocks or corrections (saved right
   * away, or after a pause with `soon`). */
  updateEvent: (delta: Omit<EventDelta, "labels">, soon?: boolean) => void;
  /** Pick the kind of event: its categories are added, none removed. */
  pickTemplate: (id: TemplateId) => void;
  /** Delete a category (its labels stay stored but count for nothing). */
  deleteCategory: (id: string) => void;
  /** Put these photos in the category called `name`, made first if there is
   * none (an own one). */
  labelWithName: (indices: number[], name: string) => void;
  /** Labels set or taken off by hand, per photo hash. */
  labels: Record<string, LabelOverrides>;
  /** Each photo's labels (by hand and by time), aligned to `photos`. */
  photoLabels: Label[][];
  /** The category the clock gives each photo, aligned to `photos`. */
  autoLabels: (string | undefined)[];
  /** Put category `id` on the photos, or take it off when all have it. */
  toggleLabel: (indices: number[], id: string) => void;
  /** The same for the category with key 1-9. */
  toggleLabelKey: (indices: number[], key: number) => void;
  /** Give the photos' lecture and break back to the clock. */
  resetLabels: (indices: number[]) => void;
  /** Photos the face count suggests for the group, aligned to `photos`. */
  groupSuggested: boolean[];
  /** Take the suggestion: these photos go in the group. */
  acceptGroup: (indices: number[]) => void;
  /** Turn it down for these photos (remembered, like a label taken off). */
  dismissGroup: (indices: number[]) => void;
}

/** The event's own values, categories, camera clocks and JPG corrections. */
export interface EventSetup {
  info: EventInfo;
  categories: Record<string, Category>;
  clocks: Record<string, Clock>;
  /** Per category id. */
  adjust: Record<string, Adjust>;
  /** A photo's own, per hash. */
  photoAdjust: Record<string, Adjust>;
}

const NO_EVENT: EventSetup = { info: {}, categories: {}, clocks: {}, adjust: {}, photoAdjust: {} };

/** Corrections as read: in range; a category's without empty ones. */
function cleanAdjusts(map: Record<string, unknown> | undefined, keepEmpty = false): Record<string, Adjust> {
  const out: Record<string, Adjust> = {};
  for (const [k, v] of Object.entries(map ?? {})) {
    const a = keepEmpty ? clampAdjust(v) : normalizeAdjust(v);
    if (a) out[k] = a;
  }
  return out;
}

/** The event with changes applied. */
export function patchedEvent(cur: EventSetup, delta: EventDelta): EventSetup {
  return {
    info: patched(cur.info as Record<string, unknown>, delta.event) as EventInfo,
    categories: patched(cur.categories, delta.categories),
    clocks: patched(cur.clocks, delta.clocks),
    adjust: patched(cur.adjust, delta.adjust),
    photoAdjust: patched(cur.photoAdjust, delta.photoAdjust),
  };
}

/** The event as a destination has it. */
export function eventOf(ev: EventView): EventSetup {
  return {
    info: ev.event,
    categories: ev.categories,
    clocks: ev.clocks,
    adjust: cleanAdjusts(ev.adjust),
    photoAdjust: cleanAdjusts(ev.photoAdjust, true),
  };
}

/** Categories and labels: by hand (in `review`), by the time and by faces. */
export function useLabels({
  review,
  photos,
  commit,
  save,
}: {
  review: ReviewData;
  photos: Photo[];
  /** Change photos as one undo step. */
  commit: (media: "photos", changes: Change[]) => void;
  /** Store a change of the event now, or `soon`. */
  save: (delta: EventDelta, soon: boolean) => void;
}) {
  const { labels, labelsRef, decisionsRef } = review;
  const { settings } = useSettings();
  const t = useT();
  /** Names of the built-in categories in the language shown now. */
  const builtinNames = t.event.builtin;

  /** The event as stored (built-ins are added for showing). */
  const [eventStored, setEventStoredValue] = useState<EventSetup>(NO_EVENT);
  const eventRef = useRef<EventSetup>(NO_EVENT);
  function setEventStored(next: EventSetup) {
    eventRef.current = next;
    setEventStoredValue(next);
  }

  /** `soon`: save after a pause, for changes that come in a stream (sliders). */
  function updateEvent(delta: Omit<EventDelta, "labels">, soon = false) {
    setEventStored(patchedEvent(eventRef.current, delta));
    save(delta, soon);
  }

  function pickTemplate(id: TemplateId) {
    const cur = eventRef.current;
    // Built-ins never saved (never used) don't come along: the kind picked says
    // which categories there are now. A kind picked by mistake leaves nothing
    // behind: its categories go again while no photo is in them.
    const used = new Set<string>();
    for (const o of Object.values(labelsRef.current)) for (const k of Object.keys(o)) used.add(k);
    for (const ls of photoLabels) for (const l of ls) used.add(l.id);
    const all = [eventEn.templates.categories, eventPl.templates.categories];
    const drop = unusedFromOthers(id, orderCategories(cur.categories), all, (c) => used.has(c));
    const kept = Object.fromEntries(Object.entries(cur.categories).filter(([k]) => !drop.includes(k)));
    const added = templateCategories(id, orderCategories(kept), t.event.templates.categories, all);
    const removed = Object.fromEntries(drop.map((k) => [k, null]));
    updateEvent({ event: { template: id, agenda: null }, categories: { ...removed, ...added } });
  }

  function deleteCategory(id: string) {
    const cur = eventRef.current;
    if (cur.info.template) {
      updateEvent({ categories: { [id]: null } });
      return;
    }
    // An event from before 1.5.1 always showed partners, group and breaks.
    // Deleting one makes it a big event: the other built-ins are saved so
    // they stay, and from then on any category can go.
    updateEvent({
      event: { template: "bigEvent" },
      categories: { ...missingBuiltins(cur.categories, builtinNames), [id]: null },
    });
  }

  function labelWithName(all: number[], typed: string) {
    const name = typed.trim();
    if (!name) return;
    const key = name.toLocaleLowerCase();
    let id = categoryList.find((c) => c.name.trim().toLocaleLowerCase() === key)?.id;
    if (!id) {
      id = newCategoryId("c");
      updateEvent({ categories: addCategories(categoryList, [{ id, category: { kind: "custom", name, order: 0 } }]) });
    }
    const has = (i: number) => photoLabels[i]?.some((l) => l.id === id) ?? false;
    const target = id;
    labelPhotos(all.filter((i) => photos[i]?.hash && !has(i)).map((index) => ({ index, patch: { [target]: true } })));
  }

  /** Label changes for photos, undoable like decisions. The built-in
   * categories are saved with the first label, named in this language. */
  function labelPhotos(patches: { index: number; patch: LabelPatch }[]) {
    const changes = patches
      .filter((p) => photos[p.index]?.hash && Object.keys(p.patch).length)
      .map(({ index, patch }) => ({
        index,
        hash: photos[index].hash,
        decision: decisionsRef.current[index],
        labels: patch,
      }));
    if (!changes.length) return;
    const builtins = missingBuiltins(eventRef.current.categories, builtinNames, eventRef.current.info.template);
    if (Object.keys(builtins).length) updateEvent({ categories: builtins });
    commit("photos", changes);
  }

  const categories = useMemo(
    () => withBuiltins(eventStored.categories, builtinNames, eventStored.info.template),
    [eventStored.categories, builtinNames, eventStored.info.template],
  );
  const categoryList = useMemo(() => orderCategories(categories), [categories]);
  const event = useMemo(() => ({ ...eventStored, categories }), [eventStored, categories]);
  // The agenda switched off: lectures stay as categories, by hand only.
  const day = agendaDay(eventStored.info);
  const slots = useMemo(() => lectureSlots(categories, day), [categories, day]);
  const autoLabels = useMemo(
    () => photos.map((p) => autoCategory(correctedMs(p.meta, eventStored.clocks), slots, day)),
    [photos, eventStored.clocks, day, slots],
  );
  const photoLabels = useMemo(
    () => photos.map((p, i) => effectiveLabels(p.hash ? labels[p.hash] : undefined, autoLabels[i], categories)),
    [photos, labels, autoLabels, categories],
  );

  function toggleLabel(all: number[], id: string) {
    const cat = categories[id];
    const indices = all.filter((i) => photos[i]?.hash);
    if (!cat || !indices.length) return;
    const has = (i: number) => photoLabels[i]?.some((l) => l.id === id) ?? false;
    const on = !indices.every(has);
    labelPhotos(
      indices
        .filter((i) => has(i) !== on)
        .map((index) => ({ index, patch: togglePatch(on, id, categories) })),
    );
  }

  // Faces: counted in the background for every listed photo with a JPG.
  useEffect(() => {
    if (!settings.detectFaces) {
      stopCountingFaces();
      return;
    }
    const items = photos.flatMap((p) => (p.hash && p.jpgPath ? [{ hash: p.hash, path: p.jpgPath }] : []));
    if (items.length) countFaces(items, true);
  }, [photos, settings.detectFaces]);
  // Recomputed as counts arrive, but only a changed suggestion re-renders
  // (counts come in several times a second during a scan).
  const [groupSuggested, setGroupSuggested] = useState<boolean[]>([]);
  useEffect(() => {
    const update = () => {
      const next = photos.map(
        (p, i) =>
          settings.detectFaces &&
          !!p.hash &&
          !!categories[GROUP_ID] &&
          suggestsGroup(faceCount(p.hash), labels[p.hash], photoLabels[i], settings.groupFaces),
      );
      setGroupSuggested((prev) => (prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next));
    };
    update();
    return subscribeFaces(update);
  }, [photos, labels, photoLabels, categories, settings.detectFaces, settings.groupFaces]);

  function acceptGroup(all: number[]) {
    labelPhotos(all.filter((i) => groupSuggested[i]).map((index) => ({ index, patch: { [GROUP_ID]: true } })));
  }

  function dismissGroup(all: number[]) {
    labelPhotos(all.filter((i) => groupSuggested[i]).map((index) => ({ index, patch: { [GROUP_ID]: false } })));
  }

  function toggleLabelKey(all: number[], key: number) {
    const cat = categoryList.find((c) => c.key === key);
    if (cat) toggleLabel(all, cat.id);
  }

  function resetLabels(all: number[]) {
    labelPhotos(
      all.map((index) => {
        const h = photos[index]?.hash;
        return { index, patch: resetAutoPatch(h ? labelsRef.current[h] : undefined, categories) };
      }),
    );
  }

  const app: LabelActions = {
    event,
    categoryList,
    updateEvent,
    pickTemplate,
    deleteCategory,
    labelWithName,
    labels,
    photoLabels,
    autoLabels,
    toggleLabel,
    toggleLabelKey,
    resetLabels,
    groupSuggested,
    acceptGroup,
    dismissGroup,
  };
  return { app, setEvent: setEventStored };
}
