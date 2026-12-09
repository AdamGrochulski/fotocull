import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  useAppState,
  COMPARE_MAX,
  type CopyStatus,
  type EarlierStatus,
} from "../state/appStore";
import { useBursts } from "../state/useBursts";
import { namePreview, type Attrs } from "../state/decisions";
import { sanitizeName } from "../lib/names";
import { RenameField } from "./ReviewScreen";
import { digitOf, DIGITS, hintOnly, SHIFT_DIGITS, type Binding } from "../lib/keys";
import { KeyLegend, useKeymap } from "./KeyLegend";
import { JobProgress } from "./JobProgress";
import { SettingsButton } from "./SettingsDialog";
import { EventButton } from "./EventDialog";
import { CategoryPicker, LabelBadges } from "./Labels";
import { openEventDialog } from "../state/eventDialog";
import { useExportJob } from "../state/exportJob";
import { faceCount, stopCountingFaces, useFaceJob } from "../state/faces";
import { openInEditor } from "../lib/editor";
import { correctedMs, type Label, type OrderedCategory } from "../lib/labels";
import { blockLabel, layoutGrid, moveRows, rowAt, timeBlocks, type Block } from "../lib/blocks";
import { GRID_BLOCK_GAPS, type GridBlockGap } from "../lib/settingsStore";
import { useLang } from "../i18n";
import { useSettings } from "../state/settings";
import { assetUrl, previewMissing, requestPreviews, usePreview } from "../lib/previews";
import { VERY_SLOW_SHUTTER_S, shutterLabel } from "../lib/report";
import { useT } from "../i18n";
import type { Decision } from "../types/review";
import type { Photo } from "../types/photo";
import { Icon } from "./Icon";
import "./GridView.css";

/** "all" leaves out photos copied this session and those from earlier
 * sessions (copied ones stay in when a category is picked, so their labels
 * can be changed); "copied", "rejectedEarlier" and "noRaw" show only them. */
type Filter = "all" | "undecided" | "accepted" | "rejected" | "copied" | "rejectedEarlier" | "noRaw";

/** Copied wins over an earlier status (a RAW just added), which wins over copying. */
type Status = CopyStatus | EarlierStatus;

/** One cell: a photo, or the visible head of a collapsed burst. */
interface Item {
  index: number;
  /** All frames of the collapsed burst this cell stands for (head first). */
  stack?: number[];
  /** Part of a burst (expanded or stacking off). */
  inBurst: boolean;
}

const GAP = 10;
/** Room around the canvas so focus rings and the scrollbar never clip tiles. */
const PAD = { left: 4, right: 14, y: 4 };
const TARGET_TILE = 200;
/** Thumbnail box height relative to tile width (3:2 and 2:3 frames both fit). */
const IMAGE_RATIO = 0.72;
const CAPTION = 24;
/** Rows rendered above and below the viewport. */
const OVERSCAN = 2;
/** A block's header row. */
const HEAD_H = 40;

/** Photos of one category, without any, all ("any"), or suggested for the
 * group by their faces. */
type CategoryFilter = "any" | "none" | "suggested" | { id: string };

/** The filters survive the review screen remounting, not a restart. */
const prefs: { filter: Filter; category: CategoryFilter } = { filter: "all", category: "any" };

/**
 * Grid of every photo, for an overview and bulk decisions. Bursts (frames shot
 * within 2 s of each other) collapse into one stacked cell. Select with click,
 * Shift and Ctrl like a file manager, then A / X to decide, C to compare.
 * Only the rows on screen are rendered, so thousands of photos scroll smoothly.
 */
export function GridView() {
  const t = useT();
  const tg = t.grid;
  const exportJob = useExportJob();
  const {
    photos,
    decisions,
    reviewIndex,
    backToResult,
    showSingle,
    decideMany,
    compareIndices,
    copyStage,
    copyProgress,
    copyState,
    pendingCopies,
    copyNow,
    cancelCopy,
    cancelling,
    earlier,
    reviewTotal,
    photoNumber,
    restorePhotos,
    toggleAddRaw,
    undo,
    undoDepth,
    toggleArwMany,
    renameMany,
    nameSuggestions,
    draftFor,
    photoLabels,
    categoryList,
    event,
    labelWithName,
    toggleLabelKey,
    resetLabels,
    groupSuggested,
    acceptGroup,
    dismissGroup,
  } = useAppState();
  const faceJob = useFaceJob();
  const te = t.event;

  const [filter, setFilter] = useState<Filter>(prefs.filter);
  const [category, setCategory] = useState<CategoryFilter>(prefs.category);
  prefs.category = category;
  /** The list of every category (K) is open for the selection. */
  const [picker, setPicker] = useState(false);
  const categoryById = useMemo(() => new Map(categoryList.map((c) => [c.id, c])), [categoryList]);
  // A deleted category's filter falls back to any.
  useEffect(() => {
    if (typeof category === "object" && !categoryById.has(category.id)) setCategory("any");
  }, [category, categoryById]);
  const categoryCounts = useMemo(() => {
    const out = new Map<string, number>();
    let none = 0;
    for (const list of photoLabels) {
      if (!list.length) none++;
      for (const l of list) out.set(l.id, (out.get(l.id) ?? 0) + 1);
    }
    return { byId: out, none };
  }, [photoLabels]);
  const { settings, updateView } = useSettings();
  const stack = settings.view.gridStack;
  const setStack = (on: boolean) => updateView({ gridStack: on });
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set());
  const [focus, setFocus] = useState(() => Math.min(reviewIndex, photos.length - 1));
  const [selected, setSelected] = useState<Set<number>>(() => new Set([focus]));
  const anchor = useRef(focus);
  prefs.filter = filter;

  const { groups } = useBursts();
  /** The name bar (N) is open for the selection. */
  const [naming, setNaming] = useState(false);
  const statuses = useMemo(
    () =>
      photos.map((p): Status | undefined => {
        if (!p.hash) return undefined;
        const copy = copyState[p.hash];
        return copy === "copied" ? copy : (earlier[p.hash] ?? copy);
      }),
    [photos, copyState, earlier],
  );
  const counts = useMemo(() => {
    const c = { copied: 0, rejectedEarlier: 0, noRaw: 0 };
    for (const st of statuses) {
      if (st === "copied") c.copied++;
      else if (st === "rejected") c.rejectedEarlier++;
      else if (st === "noRaw") c.noRaw++;
    }
    return c;
  }, [statuses]);
  // A filter whose photos are all gone (restored, copied) falls back to all.
  useEffect(() => {
    if ((filter === "copied" || filter === "rejectedEarlier" || filter === "noRaw") && counts[filter] === 0) {
      setFilter("all");
    }
  }, [filter, counts]);
  const items = useMemo(() => {
    const inCategory = (i: number) => {
      const list = photoLabels[i] ?? [];
      if (category === "any") return true;
      if (category === "none") return list.length === 0;
      if (category === "suggested") return groupSuggested[i];
      return list.some((l) => l.id === category.id);
    };
    return buildItems(groups, decisions, statuses, filter, stack, expanded, inCategory, category !== "any");
  }, [groups, decisions, statuses, filter, stack, expanded, category, photoLabels, groupSuggested]);
  const suggestedCount = useMemo(() => groupSuggested.filter(Boolean).length, [groupSuggested]);
  // Once every suggestion is answered, back to any category.
  useEffect(() => {
    if (category === "suggested" && suggestedCount === 0) setCategory("any");
  }, [category, suggestedCount]);
  const position = useMemo(() => {
    const m = new Map<number, number>();
    items.forEach((it, pos) => m.set(it.index, pos));
    return m;
  }, [items]);
  // Blocks of the shoot by time, over every photo (so they don't move with
  // the filters); the grid shows those with something in them.
  const blockGap = settings.view.gridBlocks;
  const times = useMemo(() => photos.map((p) => correctedMs(p.meta, event.clocks)), [photos, event.clocks]);
  const blocking = useMemo(() => (blockGap > 0 ? timeBlocks(times, blockGap) : null), [times, blockGap]);
  /** Photos of each block among the cells (a collapsed burst counts whole). */
  const blockPhotos = useMemo(() => {
    const m = new Map<number, number[]>();
    if (!blocking) return m;
    for (const it of items) {
      const b = blocking.of[it.index];
      const list = m.get(b) ?? [];
      list.push(...(it.stack ?? [it.index]));
      m.set(b, list);
    }
    return m;
  }, [items, blocking]);

  // Keep the focus on a visible cell when filters or stacks change.
  useEffect(() => {
    if (items.length && !position.has(focus)) {
      const next = items.find((it) => it.index >= focus) ?? items[items.length - 1];
      setFocus(next.index);
    }
  }, [items, position, focus]);

  // --- layout / virtualisation ---------------------------------------------
  const scrollRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [scrollTop, setScrollTop] = useState(0);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () =>
      setBox({ w: el.clientWidth - PAD.left - PAD.right, h: el.clientHeight });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);

  const cols = Math.max(2, Math.floor((box.w + GAP) / (TARGET_TILE + GAP)));
  const tileW = box.w > 0 ? (box.w - GAP * (cols - 1)) / cols : TARGET_TILE;
  const imageH = Math.round(tileW * IMAGE_RATIO);
  const rowH = imageH + CAPTION + GAP;
  const layout = useMemo(
    () =>
      layoutGrid(items.length, cols, rowH, HEAD_H, blocking ? (pos) => blocking.of[items[pos].index] : () => undefined),
    [items, cols, rowH, blocking],
  );
  const firstRow = Math.max(0, rowAt(layout.rows, scrollTop, rowH, HEAD_H) - OVERSCAN);
  const lastRow = Math.min(layout.rows.length - 1, rowAt(layout.rows, scrollTop + box.h, rowH, HEAD_H) + OVERSCAN);
  const shownRows = layout.rows.slice(firstRow, lastRow + 1);
  const visible = shownRows.flatMap((r) =>
    "head" in r ? [] : items.slice(r.from, r.to).map((it, k) => ({ it, pos: r.from + k, row: r })),
  );
  /** Top of the row a cell is in, or of its block's header when it opens the block. */
  const rowTop = (pos: number) => {
    const r = layout.rowOf[pos];
    if (r === undefined) return 0;
    const above = layout.rows[r - 1];
    return above && "head" in above ? above.top : layout.rows[r].top;
  };

  // Previews for what's on screen jump the background queue.
  useEffect(() => {
    const reqs = visible.flatMap(({ it: { index } }) => {
      const p = photos[index];
      return p?.hash && p.jpgPath ? [{ hash: p.hash, path: p.jpgPath }] : [];
    });
    const timer = window.setTimeout(() => void requestPreviews(reqs), 60);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstRow, lastRow, items, photos]);

  // Keyboard moves keep the focused cell in view.
  const scrollToFocus = useRef(false);
  useEffect(() => {
    if (!scrollToFocus.current) return;
    scrollToFocus.current = false;
    const el = scrollRef.current;
    const pos = position.get(focus);
    if (!el || pos === undefined) return;
    const top = rowTop(pos);
    const bottom = layout.rows[layout.rowOf[pos]].top + rowH;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (bottom > el.scrollTop + el.clientHeight) {
      el.scrollTop = bottom - el.clientHeight;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, position, layout, rowH]);

  // Start with the photo the single view was on in sight.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const pos = position.get(focus);
    if (el && pos !== undefined && box.h > 0) {
      el.scrollTop = Math.max(0, rowTop(pos) - box.h / 3);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [box.h > 0]);

  // --- selection --------------------------------------------------------------
  /** Photo indices the selection stands for (a collapsed stack = all its frames). */
  function targets(sel: Set<number> = selected): number[] {
    const out = new Set<number>();
    for (const it of items) {
      if (!sel.has(it.index)) continue;
      for (const i of it.stack ?? [it.index]) out.add(i);
    }
    return [...out].sort((a, b) => a - b);
  }

  function select(index: number, mode: "only" | "toggle" | "range") {
    setFocus(index);
    if (mode === "only") {
      anchor.current = index;
      setSelected(new Set([index]));
    } else if (mode === "toggle") {
      anchor.current = index;
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(index)) next.delete(index);
        else next.add(index);
        return next;
      });
    } else {
      const a = position.get(anchor.current) ?? position.get(index) ?? 0;
      const b = position.get(index) ?? a;
      const [lo, hi] = a < b ? [a, b] : [b, a];
      setSelected(new Set(items.slice(lo, hi + 1).map((it) => it.index)));
    }
  }

  function toggleStack(head: number) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(head)) next.delete(head);
      else next.add(head);
      return next;
    });
  }

  /** Name and ARW choice a tile shows: a kept photo's, or one given before deciding. */
  function shownAttrs(i: number): Attrs | undefined {
    const d = decisions[i];
    return d ? (d.kind === "accept" ? d : undefined) : draftFor(photos[i]?.hash);
  }

  function applyName(name: string) {
    renameMany(targets(), name);
    setNaming(false);
  }

  /** Undo the last change and select what it put back. */
  function undoHere() {
    const back = undo("photos");
    if (!back) return;
    scrollToFocus.current = true;
    setFocus(back[0]);
    setSelected(new Set(back));
  }

  function compareSelection() {
    const sel = targets();
    if (sel.length >= 2) compareIndices(sel.slice(0, COMPARE_MAX));
  }

  // --- keyboard ---------------------------------------------------------------
  const pos = position.get(focus) ?? 0;
  const move = (delta: number) => (e: KeyboardEvent) => {
    const next = items[Math.max(0, Math.min(items.length - 1, pos + delta))];
    if (!next) return false;
    scrollToFocus.current = true;
    select(next.index, e.shiftKey ? "range" : "only");
  };
  const page = Math.max(1, Math.floor(box.h / rowH));
  const moveRow = (steps: number) => (e: KeyboardEvent) => {
    const next = items[moveRows(layout, pos, steps)];
    if (!next) return false;
    scrollToFocus.current = true;
    select(next.index, e.shiftKey ? "range" : "only");
  };
  // Moving may auto-repeat; verdicts may not (a held key would sweep).
  // Ctrl+C is the system's (copy), not compare.
  const keymap: Binding[] = [
    { keys: ["A"], run: () => decideMany(targets(), "accept"), hint: { label: tg.keys.keep } },
    { keys: ["X", "Delete"], run: () => decideMany(targets(), "reject"), hint: { label: tg.keys.reject, keys: ["X"] } },
    {
      keys: ["0"],
      run: () => decideMany(targets(), null),
      hint: { label: filter === "rejectedEarlier" ? tg.keys.restore : tg.keys.clear },
    },
    { keys: ["R"], run: () => toggleArwMany(targets()), hint: { label: filter === "noRaw" ? tg.keys.addRaw : "ARW" } },
    { keys: ["N"], run: () => (selCount ? setNaming(true) : false), hint: { label: tg.keys.name } },
    {
      keys: [...DIGITS, ...SHIFT_DIGITS],
      run: (e) => toggleLabelKey(targets(), digitOf(e) ?? 0),
      hint: { label: te.keys.categories, keys: ["1-9"] },
    },
    { keys: ["Shift+0"], run: () => resetLabels(targets()), hint: { label: te.keys.resetAuto, more: true } },
    { keys: ["K"], run: () => (selCount ? setPicker(true) : false), hint: { label: te.keys.pick, more: true } },
    { keys: ["E"], run: () => openEventDialog(), hint: { label: te.keys.event, more: true } },
    { keys: ["O"], run: () => void openInEditor(targets().map((i) => photos[i]?.hash), t.review.editor), hint: { label: t.review.editor.key, more: true } },
    {
      keys: ["Y"],
      run: (e) => {
        const sel = targets().filter((i) => groupSuggested[i]);
        if (!sel.length) return false;
        (e.shiftKey ? dismissGroup : acceptGroup)(sel);
      },
      hint: { label: te.faces.keyAccept, more: true },
    },
    hintOnly(te.faces.keyDismiss, ["Shift+Y"]),
    { keys: ["U", "Backspace", "Mod+Z"], run: undoHere, hint: { label: tg.keys.undo, keys: ["U"] } },
    {
      keys: ["C"],
      run: () => {
        const head = items[pos];
        if (selected.size <= 1 && head?.stack) compareIndices(head.stack.slice(0, COMPARE_MAX));
        else compareSelection();
      },
      hint: { label: tg.keys.compare },
    },
    {
      keys: ["S"],
      run: () => {
        const head = items[pos];
        const group = groups.find((g) => g.includes(head?.index ?? -1));
        if (!group || group.length < 2) return false;
        toggleStack(group[0]);
      },
      hint: { label: tg.keys.stack },
    },
    {
      keys: ["Enter", "Space", "G", "Escape"],
      run: (e) => (naming && e.key === "Escape" ? setNaming(false) : showSingle(focus)),
      hint: { label: tg.keys.open, keys: ["Enter"] },
    },
    hintOnly(tg.keys.undo, ["Backspace", "Mod+Z"]),
    { keys: ["Mod+A"], run: () => setSelected(new Set(items.map((it) => it.index))), hint: { label: tg.keys.selectAll, more: true } },
    hintOnly(tg.keys.clickSelect, ["Shift", "Ctrl"]),
    hintOnly(tg.keys.single, ["G"]),
    { keys: ["ArrowRight"], run: move(1), repeat: true },
    { keys: ["ArrowLeft"], run: move(-1), repeat: true },
    { keys: ["ArrowDown"], run: moveRow(1), repeat: true },
    { keys: ["ArrowUp"], run: moveRow(-1), repeat: true },
    { keys: ["PageDown"], run: moveRow(page), repeat: true },
    { keys: ["PageUp"], run: moveRow(-page), repeat: true },
    { keys: ["Home"], run: move(-pos), repeat: true },
    { keys: ["End"], run: move(items.length), repeat: true },
  ];
  useKeymap(keymap);

  // --- header numbers ---------------------------------------------------------
  const inReview = (i: number) => photoNumber(i) > 0;
  const accepted = decisions.filter((d, i) => d?.kind === "accept" && inReview(i)).length;
  const rejected = decisions.filter((d, i) => d?.kind === "reject" && inReview(i)).length;
  const left = reviewTotal - accepted - rejected;
  const selCount = targets().length;
  const suggestedSel = targets().filter((i) => groupSuggested[i]).length;
  const chip = (f: "copied" | "rejectedEarlier" | "noRaw") =>
    counts[f] > 0 && (
      <button
        className={`grid-filter ${filter === f ? "is-active" : ""}`}
        onClick={() => setFilter(f)}
        aria-pressed={filter === f}
        title={tg.filters.titles[f]}
      >
        {tg.filters.names[f]} {counts[f]}
      </button>
    );

  return (
    <div className="grid-view">
      <header className="grid-top">
        <button className="fc-btn" onClick={backToResult}>
          {tg.results}
        </button>
        <div className="grid-tally" aria-live="polite">
          <span className="is-accept">{tg.tally.kept(accepted)}</span>
          <span className="is-reject">{tg.tally.rejected(rejected)}</span>
          <span>{tg.left(left)}</span>
        </div>
        <div className="grid-filters" role="group" aria-label={tg.filters.label}>
          {(["all", "undecided", "accepted", "rejected"] as Filter[]).map((f) => (
            <button
              key={f}
              className={`grid-filter ${filter === f ? "is-active" : ""}`}
              onClick={() => setFilter(f)}
              aria-pressed={filter === f}
            >
              {tg.filters.names[f]}
            </button>
          ))}
          {chip("copied")}
          {chip("rejectedEarlier")}
          {chip("noRaw")}
        </div>
        <select
          className={`grid-category ${category === "any" ? "" : "is-active"}`}
          aria-label={te.filter.label}
          title={te.filter.label}
          value={typeof category === "object" ? category.id : category}
          onChange={(e) => {
            const v = e.currentTarget.value;
            setCategory(v === "any" || v === "none" || v === "suggested" ? v : { id: v });
            e.currentTarget.blur();
          }}
        >
          <option value="any">{te.filter.any}</option>
          <option value="none">
            {te.filter.none} ({categoryCounts.none})
          </option>
          {suggestedCount > 0 && (
            <option value="suggested">
              {te.faces.filter} ({suggestedCount})
            </option>
          )}
          {categoryList.map((c) => (
            <option key={c.id} value={c.id}>
              {c.key ? `${c.key}. ` : ""}
              {c.name} ({categoryCounts.byId.get(c.id) ?? 0})
            </option>
          ))}
        </select>
        {filter === "rejectedEarlier" && (
          <button className="fc-btn" onClick={() => restorePhotos(targets(), null)} disabled={selCount === 0}>
            {tg.top.restore(selCount)}
          </button>
        )}
        {filter === "noRaw" && (
          <button className="fc-btn" onClick={() => toggleAddRaw(targets())} disabled={selCount === 0}>
            {tg.top.addRaw(selCount)}
          </button>
        )}
        {category === "suggested" && (
          <>
            <button
              className="fc-btn"
              onClick={() => acceptGroup(targets())}
              disabled={suggestedSel === 0}
              title={te.faces.acceptTitle}
            >
              {te.faces.acceptMany(suggestedSel)}
            </button>
            <button
              className="fc-btn"
              onClick={() => dismissGroup(targets())}
              disabled={suggestedSel === 0}
              title={te.faces.dismissTitle}
            >
              {te.faces.dismissMany(suggestedSel)}
            </button>
          </>
        )}
        <label
          className="review-toggle grid-stack-toggle"
          title={tg.top.stackTitle(settings.burstGapSec)}
        >
          <input type="checkbox" checked={stack} onChange={(e) => setStack(e.currentTarget.checked)} />
          <span>{tg.top.stack}</span>
        </label>
        <label className="grid-blocks" title={tg.blocks.title}>
          <span>{tg.blocks.label}</span>
          <select
            className="grid-category"
            value={blockGap}
            onChange={(e) => {
              updateView({ gridBlocks: Number(e.currentTarget.value) as GridBlockGap });
              e.currentTarget.blur();
            }}
          >
            {GRID_BLOCK_GAPS.map((g) => (
              <option key={g} value={g}>
                {tg.blocks.gap(g)}
              </option>
            ))}
          </select>
        </label>
        <span className="grid-top__right">
          <EventButton />
          <SettingsButton />
          <button
            className="fc-btn"
            onClick={() => setNaming(true)}
            disabled={selCount === 0}
            title={tg.top.nameTitle}
          >
            {tg.top.name}
          </button>
          <button
            className="fc-btn"
            onClick={undoHere}
            disabled={undoDepth.photos === 0}
            title={tg.undoTitle}
          >
            {t.common.undo}
          </button>
          <button className="fc-btn" onClick={() => showSingle(focus)} title={tg.top.singleTitle}>
            {tg.top.single}
          </button>
          <button
            className="fc-btn"
            onClick={() => void openInEditor(targets().map((i) => photos[i]?.hash), t.review.editor)}
            title={t.review.editor.buttonTitle}
          >
            {t.review.editor.button}
          </button>
          {faceJob.kind === "running" && faceJob.total > 0 && (
            <button className="grid-export-job" onClick={stopCountingFaces} title={te.faces.jobTitle}>
              <JobProgress key={faceJob.jobId} compact label={te.faces.job} done={faceJob.done} total={faceJob.total} />
            </button>
          )}
          {exportJob.kind === "running" && (
            <button className="grid-export-job" onClick={() => openEventDialog("export")} title={t.event.export.progress}>
              <JobProgress
                key={exportJob.jobId}
                compact
                label={tg.exporting}
                done={exportJob.progress?.done ?? 0}
                total={exportJob.progress?.total ?? 0}
                bytesDone={exportJob.progress?.bytesDone}
                bytesTotal={exportJob.progress?.bytesTotal}
              />
            </button>
          )}
          {copyStage === "copying" ? (
            <JobProgress
              compact
              label={tg.copying}
              done={copyProgress?.done ?? 0}
              total={copyProgress?.total ?? pendingCopies}
              bytesDone={copyProgress?.bytesDone}
              bytesTotal={copyProgress?.bytesTotal}
              onCancel={cancelCopy}
              cancelling={cancelling}
            />
          ) : (
            <button
              className="fc-btn fc-btn--primary"
              onClick={() => void copyNow()}
              disabled={pendingCopies === 0}
              title={pendingCopies === 0 ? tg.top.copyNothingTitle : tg.top.copyTitle}
            >
              {tg.top.copy(pendingCopies)}
            </button>
          )}
        </span>
      </header>

      {picker && selCount > 0 && <CategoryPicker indices={targets()} onClose={() => setPicker(false)} />}

      {naming && selCount > 0 && (
        <NameBar
          count={selCount}
          initial={(() => {
            const names = new Set(targets().map((i) => shownAttrs(i)?.newName ?? ""));
            return names.size === 1 ? [...names][0] : "";
          })()}
          suggestions={nameSuggestions}
          onApply={applyName}
          onCancel={() => setNaming(false)}
        />
      )}

      <div
        className="grid-scroll"
        ref={scrollRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      >
        {items.length === 0 ? (
          <p className="grid-empty">{tg.top.empty}</p>
        ) : (
          <div
            className="grid-canvas"
            style={{
              height: layout.height - GAP + 2 * PAD.y,
              marginLeft: PAD.left,
              width: Math.max(0, box.w),
            }}
          >
            {blocking &&
              shownRows.map((r) =>
                "head" in r ? (
                  <BlockHeader
                    key={`b${r.head}`}
                    block={blocking.blocks[r.head]}
                    photos={blockPhotos.get(r.head) ?? []}
                    top={PAD.y + r.top}
                    onSelect={(indices) => {
                      const heads = items.filter((it) => (it.stack ?? [it.index]).some((i) => indices.includes(i)));
                      if (!heads.length) return;
                      setFocus(heads[0].index);
                      anchor.current = heads[0].index;
                      setSelected(new Set(heads.map((it) => it.index)));
                    }}
                    onName={labelWithName}
                  />
                ) : null,
              )}
            {visible.map(({ it, pos, row }) => {
              return (
                <GridTile
                  key={it.index}
                  item={it}
                  number={photoNumber(it.index)}
                  photo={photos[it.index]}
                  decision={decisions[it.index]}
                  attrs={shownAttrs(it.index)}
                  status={statuses[it.index]}
                  labels={it.stack ? stackLabels(it.stack, photoLabels) : (photoLabels[it.index] ?? [])}
                  suggested={
                    (it.stack ?? [it.index]).some((i) => groupSuggested[i])
                      ? Math.max(...(it.stack ?? [it.index]).map((i) => faceCount(photos[i]?.hash) ?? 0))
                      : undefined
                  }
                  categories={categoryById}
                  stackDecisions={it.stack?.map((i) => decisions[i])}
                  focused={it.index === focus}
                  selected={selected.has(it.index)}
                  left={(pos - row.from) * (tileW + GAP)}
                  top={PAD.y + row.top}
                  width={tileW}
                  imageH={imageH}
                  onPick={(e) =>
                    select(it.index, e.shiftKey ? "range" : e.ctrlKey || e.metaKey ? "toggle" : "only")
                  }
                  onOpen={() => showSingle(it.index)}
                  onToggleStack={() => toggleStack(groups.find((g) => g.includes(it.index))![0])}
                />
              );
            })}
          </div>
        )}
      </div>

      <KeyLegend
        className="grid-keys"
        lead={<span className="grid-keys__sel">{tg.top.selected(selCount)}</span>}
        bindings={keymap}
      />
    </div>
  );
}

/** Above each block: when it was, how many photos, and quick ways to select
 * them or put them all in a category. */
function BlockHeader({
  block,
  photos,
  top,
  onSelect,
  onName,
}: {
  block: Block;
  /** The block's photos among the cells shown. */
  photos: number[];
  top: number;
  onSelect: (indices: number[]) => void;
  onName: (indices: number[], name: string) => void;
}) {
  const tb = useT().grid.blocks;
  const lang = useLang();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  function apply() {
    if (name.trim()) onName(photos, name);
    setNaming(false);
    setName("");
  }
  return (
    <div className="grid-block" style={{ top, height: HEAD_H - 8 }}>
      <button className="grid-block__when" onClick={() => onSelect(photos)} title={tb.selectTitle}>
        {blockLabel(block, lang) ?? tb.noTime}
      </button>
      <span className="grid-block__count">{tb.photos(photos.length)}</span>
      {naming ? (
        <span className="grid-block__name">
          <input
            className="ev-input"
            autoFocus
            value={name}
            placeholder={tb.namePlaceholder}
            onChange={(e) => setName(e.currentTarget.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") apply();
              else if (e.key === "Escape") setNaming(false);
            }}
            onBlur={() => !name.trim() && setNaming(false)}
          />
          <button className="fc-btn" onMouseDown={(e) => e.preventDefault()} onClick={apply} disabled={!name.trim()}>
            {tb.apply}
          </button>
        </span>
      ) : (
        <span className="grid-block__tools">
          <button className="fc-btn" onClick={() => onSelect(photos)} title={tb.selectTitle}>
            {tb.select}
          </button>
          <button className="fc-btn" onClick={() => setNaming(true)} title={tb.nameTitle}>
            {tb.name}
          </button>
        </span>
      )}
    </div>
  );
}

/** A collapsed burst's labels: every one any frame has (by time only when
 * every frame that has it got it by time). */
function stackLabels(stack: number[], photoLabels: Label[][]): Label[] {
  const out = new Map<string, Label>();
  for (const i of stack) {
    for (const l of photoLabels[i] ?? []) {
      const have = out.get(l.id);
      out.set(l.id, { id: l.id, auto: have ? have.auto && l.auto : l.auto });
    }
  }
  return [...out.values()];
}

function passes(d: Decision | undefined, status: Status | undefined, filter: Filter, copiedToo: boolean): boolean {
  if (filter === "copied") return status === "copied";
  if (filter === "rejectedEarlier") return status === "rejected";
  if (filter === "noRaw") return status === "noRaw";
  if (status === "copied" || status === "noRaw") return filter === "all" && copiedToo;
  if (status === "rejected") return false;
  if (filter === "all") return true;
  if (filter === "undecided") return !d;
  if (filter === "accepted") return d?.kind === "accept";
  return d?.kind === "reject";
}

function buildItems(
  groups: number[][],
  decisions: (Decision | undefined)[],
  statuses: (Status | undefined)[],
  filter: Filter,
  stack: boolean,
  expanded: Set<number>,
  inCategory: (i: number) => boolean,
  copiedToo: boolean,
): Item[] {
  const items: Item[] = [];
  for (const g of groups) {
    const members = g.filter((i) => passes(decisions[i], statuses[i], filter, copiedToo) && inCategory(i));
    if (members.length === 0) continue;
    const burst = g.length > 1;
    if (stack && members.length > 1 && !expanded.has(g[0])) {
      items.push({ index: members[0], stack: members, inBurst: true });
    } else {
      for (const i of members) items.push({ index: i, inBurst: burst });
    }
  }
  return items;
}

interface TileProps {
  item: Item;
  /** Number in the review (0 for photos from earlier sessions). */
  number: number;
  photo: Photo;
  decision?: Decision;
  /** New name / ARW choice of a kept photo, or given before deciding. */
  attrs?: Attrs;
  status?: Status;
  labels: Label[];
  categories: Map<string, OrderedCategory>;
  /** Faces, when the face count suggests the group. */
  suggested?: number;
  stackDecisions?: (Decision | undefined)[];
  focused: boolean;
  selected: boolean;
  left: number;
  top: number;
  width: number;
  imageH: number;
  onPick: (e: React.MouseEvent) => void;
  onOpen: () => void;
  onToggleStack: () => void;
}

function GridTile({
  item,
  number,
  photo,
  decision,
  attrs,
  status,
  labels,
  categories,
  suggested,
  stackDecisions,
  focused,
  selected,
  left,
  top,
  width,
  imageH,
  onPick,
  onOpen,
  onToggleStack,
}: TileProps) {
  const tt = useT().grid.tile;
  const preview = usePreview(photo.hash);
  // A stack shows how its frames are decided: all kept, all rejected, mixed.
  const kinds = stackDecisions ? new Set(stackDecisions.map((d) => d?.kind ?? "none")) : null;
  const tone = kinds
    ? kinds.size === 1
      ? [...kinds][0]
      : "mixed"
    : (decision?.kind ?? "none");
  const kept = stackDecisions?.filter((d) => d?.kind === "accept").length ?? 0;

  return (
    <div
      className={`grid-tile is-${tone} ${focused ? "is-focused" : ""} ${selected ? "is-selected" : ""} ${
        item.stack ? "is-stack" : ""
      }`}
      style={{ left, top, width }}
      onMouseDown={(e) => {
        if (e.shiftKey) e.preventDefault(); // no text selection on shift-click
      }}
      onClick={onPick}
      onDoubleClick={onOpen}
      role="gridcell"
      aria-selected={selected}
      title={number ? `#${number} ${photo.baseName}` : photo.baseName}
    >
      <div className="grid-tile__img" style={{ height: imageH }}>
        {preview ? (
          <img
            src={assetUrl(preview.thumb)}
            alt={photo.baseName}
            draggable={false}
            decoding="async"
            onError={() => previewMissing(photo.hash, photo.jpgPath)}
          />
        ) : photo.jpgPath ? (
          <span className="grid-tile__ph" />
        ) : (
          <span className="grid-tile__raw">{tt.arwOnly}</span>
        )}
        {item.stack && (
          <button
            className="grid-tile__stack"
            onClick={(e) => {
              e.stopPropagation();
              onToggleStack();
            }}
            title={tt.burstTitle}
          >
            <Icon name="stack" /> {item.stack.length}
          </button>
        )}
        {!item.stack && item.inBurst && <span className="grid-tile__burst" title={tt.inBurstTitle} />}
        <LabelBadges labels={labels} categories={categories} suggested={suggested} />
      </div>
      <div className="grid-tile__cap">
        {number > 0 && <span className="grid-tile__no">{number}</span>}
        <span
          className={`grid-tile__name ${attrs?.newName ? "is-renamed" : ""}`}
          title={attrs?.newName ? `${photo.baseName} → ${attrs.newName}` : undefined}
        >
          {attrs?.newName || photo.baseName}
        </span>
        {attrs?.includeArw && photo.arwPath && status !== "noRaw" && (
          <span className="grid-tile__arw" title={tt.plusRawTitle}>
            {tt.plusRaw}
          </span>
        )}
        {(photo.meta?.exposureS ?? 0) > VERY_SLOW_SHUTTER_S * 1.001 && (
          <span className="grid-tile__slow" title={tt.slowTitle}>
            {shutterLabel(photo.meta!.exposureS!)}
          </span>
        )}
        <span className="grid-tile__mark">
          {status === "copying"
            ? tt.copying
            : status === "copied"
              ? tt.copied
              : status === "rejected"
                ? tt.rejectedEarlier
                : status === "noRaw"
                  ? decision?.kind === "accept"
                    ? tt.rawQueued
                    : tt.noRaw
                  : item.stack
                ? kept
                  ? tt.keptOf(kept)
                  : ""
                : decision?.kind === "accept"
                  ? tt.kept
                  : decision?.kind === "reject"
                    ? tt.rejected
                    : ""}
        </span>
      </div>
    </div>
  );
}

/** Names the selected photos at once. Several photos with one name are copied
 * as "Ania", "Ania_1", ... so the preview shows that. */
function NameBar({
  count,
  initial,
  suggestions,
  onApply,
  onCancel,
}: {
  count: number;
  initial: string;
  suggestions: string[];
  onApply: (name: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const tn = t.grid.nameBar;
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const name = sanitizeName(value);
  return (
    <div
      className="grid-namebar"
      role="group"
      aria-label={tn.groupLabel}
      // Esc closes the bar (unless it only closed the suggestion list).
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) onCancel();
      }}
    >
      <span className="grid-namebar__label">
        {tn.label(count)}
      </span>
      <RenameField
        value={value}
        onChange={setValue}
        suggestions={suggestions}
        onAccept={() => onApply(value)}
        placeholder={tn.placeholder}
        inputRef={ref}
      />
      <span className="grid-namebar__preview">
        {name ? namePreview(name, count) : value.trim() ? tn.unusable : tn.original}
      </span>
      <button className="fc-btn" onClick={onCancel}>
        {t.common.cancel}
      </button>
      <button className="fc-btn fc-btn--primary" onClick={() => onApply(value)}>
        {tn.apply}
      </button>
    </div>
  );
}
