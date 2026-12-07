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
import { hintOnly, type Binding } from "../lib/keys";
import { KeyLegend, useKeymap } from "./KeyLegend";
import { JobProgress } from "./JobProgress";
import { SettingsButton } from "./SettingsDialog";
import { useSettings } from "../state/settings";
import { assetUrl, requestPreviews, usePreview } from "../lib/previews";
import { VERY_SLOW_SHUTTER_S, shutterLabel } from "../lib/report";
import type { Decision } from "../types/review";
import type { Photo } from "../types/photo";
import "./GridView.css";

/** "all" leaves out photos copied this session and those from earlier
 * sessions; "copied", "rejectedEarlier" and "noRaw" show only them. */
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

/** The filter survives the review screen remounting, not a restart. */
const prefs: { filter: Filter } = { filter: "all" };

/**
 * Grid of every photo, for an overview and bulk decisions. Bursts (frames shot
 * within 2 s of each other) collapse into one stacked cell. Select with click,
 * Shift and Ctrl like a file manager, then A / X to decide, C to compare.
 * Only the rows on screen are rendered, so thousands of photos scroll smoothly.
 */
export function GridView() {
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
  } = useAppState();

  const [filter, setFilter] = useState<Filter>(prefs.filter);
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
  const items = useMemo(
    () => buildItems(groups, decisions, statuses, filter, stack, expanded),
    [groups, decisions, statuses, filter, stack, expanded],
  );
  const position = useMemo(() => {
    const m = new Map<number, number>();
    items.forEach((it, pos) => m.set(it.index, pos));
    return m;
  }, [items]);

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
  const rows = Math.ceil(items.length / cols);
  const firstRow = Math.max(0, Math.floor(scrollTop / rowH) - OVERSCAN);
  const lastRow = Math.min(rows - 1, Math.ceil((scrollTop + box.h) / rowH) + OVERSCAN);
  const visible = items.slice(firstRow * cols, (lastRow + 1) * cols);

  // Previews for what's on screen jump the background queue.
  useEffect(() => {
    const reqs = visible.flatMap(({ index }) => {
      const p = photos[index];
      return p?.hash && p.jpgPath ? [{ hash: p.hash, path: p.jpgPath }] : [];
    });
    const t = window.setTimeout(() => void requestPreviews(reqs), 60);
    return () => window.clearTimeout(t);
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
    const top = Math.floor(pos / cols) * rowH;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + rowH > el.scrollTop + el.clientHeight) {
      el.scrollTop = top + rowH - el.clientHeight;
    }
  }, [focus, position, cols, rowH]);

  // Start with the photo the single view was on in sight.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const pos = position.get(focus);
    if (el && pos !== undefined && box.h > 0) {
      el.scrollTop = Math.max(0, Math.floor(pos / cols) * rowH - box.h / 3);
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
  const page = cols * Math.max(1, Math.floor(box.h / rowH));
  // Moving may auto-repeat; verdicts may not (a held key would sweep).
  // Ctrl+C is the system's (copy), not compare.
  const keymap: Binding[] = [
    { keys: ["A"], run: () => decideMany(targets(), "accept"), hint: { label: "keep" } },
    { keys: ["X", "Delete"], run: () => decideMany(targets(), "reject"), hint: { label: "reject", keys: ["X"] } },
    {
      keys: ["0"],
      run: () => decideMany(targets(), null),
      hint: { label: filter === "rejectedEarlier" ? "restore" : "clear" },
    },
    { keys: ["R"], run: () => toggleArwMany(targets()), hint: { label: filter === "noRaw" ? "add RAW" : "ARW" } },
    { keys: ["N"], run: () => (selCount ? setNaming(true) : false), hint: { label: "name" } },
    { keys: ["U", "Backspace", "Mod+Z"], run: undoHere, hint: { label: "undo", keys: ["U"] } },
    {
      keys: ["C"],
      run: () => {
        const head = items[pos];
        if (selected.size <= 1 && head?.stack) compareIndices(head.stack.slice(0, COMPARE_MAX));
        else compareSelection();
      },
      hint: { label: "compare" },
    },
    {
      keys: ["S"],
      run: () => {
        const head = items[pos];
        const group = groups.find((g) => g.includes(head?.index ?? -1));
        if (!group || group.length < 2) return false;
        toggleStack(group[0]);
      },
      hint: { label: "stack" },
    },
    {
      keys: ["Enter", "Space", "G", "Escape"],
      run: (e) => (naming && e.key === "Escape" ? setNaming(false) : showSingle(focus)),
      hint: { label: "open", keys: ["Enter"] },
    },
    hintOnly("undo", ["Backspace", "Mod+Z"]),
    { keys: ["Mod+A"], run: () => setSelected(new Set(items.map((it) => it.index))), hint: { label: "select all", more: true } },
    hintOnly("+ click select", ["Shift", "Ctrl"]),
    hintOnly("single view", ["G"]),
    { keys: ["ArrowRight"], run: move(1), repeat: true },
    { keys: ["ArrowLeft"], run: move(-1), repeat: true },
    { keys: ["ArrowDown"], run: move(cols), repeat: true },
    { keys: ["ArrowUp"], run: move(-cols), repeat: true },
    { keys: ["PageDown"], run: move(page), repeat: true },
    { keys: ["PageUp"], run: move(-page), repeat: true },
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
  const chip = (f: "copied" | "rejectedEarlier" | "noRaw", label: string, title: string) =>
    counts[f] > 0 && (
      <button
        className={`grid-filter ${filter === f ? "is-active" : ""}`}
        onClick={() => setFilter(f)}
        aria-pressed={filter === f}
        title={title}
      >
        {label} {counts[f]}
      </button>
    );

  return (
    <div className="grid-view">
      <header className="grid-top">
        <button className="fc-btn" onClick={backToResult}>
          ← Results
        </button>
        <div className="grid-tally" aria-live="polite">
          <span className="is-accept">{accepted} kept</span>
          <span className="is-reject">{rejected} rejected</span>
          <span>{left} left</span>
        </div>
        <div className="grid-filters" role="group" aria-label="Show">
          {(["all", "undecided", "accepted", "rejected"] as Filter[]).map((f) => (
            <button
              key={f}
              className={`grid-filter ${filter === f ? "is-active" : ""}`}
              onClick={() => setFilter(f)}
              aria-pressed={filter === f}
            >
              {f}
            </button>
          ))}
          {chip("copied", "copied", "Photos copied in this session (hidden from the other views)")}
          {chip(
            "rejectedEarlier",
            "rejected earlier",
            "Rejected in an earlier session or on another computer. Select and Restore (0), or keep (A)",
          )}
          {chip(
            "noRaw",
            "no RAW",
            "Copied earlier without the ARW that is on the card. Select and Add RAW (R), then Copy",
          )}
        </div>
        {filter === "rejectedEarlier" && (
          <button className="fc-btn" onClick={() => restorePhotos(targets(), null)} disabled={selCount === 0}>
            Restore {selCount}
          </button>
        )}
        {filter === "noRaw" && (
          <button className="fc-btn" onClick={() => toggleAddRaw(targets())} disabled={selCount === 0}>
            Add RAW to {selCount}
          </button>
        )}
        <label
          className="review-toggle grid-stack-toggle"
          title={`Group frames shot within ${settings.burstGapSec} s (S on one burst)`}
        >
          <input type="checkbox" checked={stack} onChange={(e) => setStack(e.currentTarget.checked)} />
          <span>Stack bursts</span>
        </label>
        <span className="grid-top__right">
          <SettingsButton />
          <button
            className="fc-btn"
            onClick={() => setNaming(true)}
            disabled={selCount === 0}
            title="One name for the selected photos (N)"
          >
            Name…
          </button>
          <button
            className="fc-btn"
            onClick={undoHere}
            disabled={undoDepth.photos === 0}
            title="Undo the last decision (U or Ctrl+Z)"
          >
            Undo
          </button>
          <button className="fc-btn" onClick={() => showSingle(focus)} title="Single photo (G / Enter)">
            Single view
          </button>
          {copyStage === "copying" ? (
            <JobProgress
              compact
              label="Copying"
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
              title={
                pendingCopies === 0
                  ? "Accept photos first"
                  : "Copy the accepted photos now and keep reviewing"
              }
            >
              Copy {pendingCopies} →
            </button>
          )}
        </span>
      </header>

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
          <p className="grid-empty">No photos match this filter.</p>
        ) : (
          <div
            className="grid-canvas"
            style={{
              height: rows * rowH - GAP + 2 * PAD.y,
              marginLeft: PAD.left,
              width: Math.max(0, box.w),
            }}
          >
            {visible.map((it, k) => {
              const pos = firstRow * cols + k;
              return (
                <GridTile
                  key={it.index}
                  item={it}
                  number={photoNumber(it.index)}
                  photo={photos[it.index]}
                  decision={decisions[it.index]}
                  attrs={shownAttrs(it.index)}
                  status={statuses[it.index]}
                  stackDecisions={it.stack?.map((i) => decisions[i])}
                  focused={it.index === focus}
                  selected={selected.has(it.index)}
                  left={(pos % cols) * (tileW + GAP)}
                  top={PAD.y + Math.floor(pos / cols) * rowH}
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
        lead={<span className="grid-keys__sel">{selCount} selected</span>}
        bindings={keymap}
      />
    </div>
  );
}

function passes(d: Decision | undefined, status: Status | undefined, filter: Filter): boolean {
  if (filter === "copied") return status === "copied";
  if (filter === "rejectedEarlier") return status === "rejected";
  if (filter === "noRaw") return status === "noRaw";
  if (status === "copied" || status === "rejected" || status === "noRaw") return false;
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
): Item[] {
  const items: Item[] = [];
  for (const g of groups) {
    const members = g.filter((i) => passes(decisions[i], statuses[i], filter));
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
          <img src={assetUrl(preview.thumb)} alt={photo.baseName} draggable={false} decoding="async" />
        ) : photo.jpgPath ? (
          <span className="grid-tile__ph" />
        ) : (
          <span className="grid-tile__raw">ARW only</span>
        )}
        {item.stack && (
          <button
            className="grid-tile__stack"
            onClick={(e) => {
              e.stopPropagation();
              onToggleStack();
            }}
            title="Burst: click (or S) to show every frame"
          >
            ▤ {item.stack.length}
          </button>
        )}
        {!item.stack && item.inBurst && <span className="grid-tile__burst" title="Part of a burst" />}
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
          <span className="grid-tile__arw" title="The ARW is copied too">
            +RAW
          </span>
        )}
        {(photo.meta?.exposureS ?? 0) > VERY_SLOW_SHUTTER_S * 1.001 && (
          <span className="grid-tile__slow" title="Slow shutter: check for motion blur">
            {shutterLabel(photo.meta!.exposureS!)}
          </span>
        )}
        <span className="grid-tile__mark">
          {status === "copying"
            ? "copying…"
            : status === "copied"
              ? "copied"
              : status === "rejected"
                ? "rejected earlier"
                : status === "noRaw"
                  ? decision?.kind === "accept"
                    ? "RAW queued"
                    : "no RAW"
                  : item.stack
                ? kept
                  ? `${kept} kept`
                  : ""
                : decision?.kind === "accept"
                  ? "kept"
                  : decision?.kind === "reject"
                    ? "rejected"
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
      aria-label="Name the selected photos"
      // Esc closes the bar (unless it only closed the suggestion list).
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) onCancel();
      }}
    >
      <span className="grid-namebar__label">
        Name {count} photo{count === 1 ? "" : "s"}
      </span>
      <RenameField
        value={value}
        onChange={setValue}
        suggestions={suggestions}
        onAccept={() => onApply(value)}
        placeholder="New name (empty keeps the original names)"
        inputRef={ref}
      />
      <span className="grid-namebar__preview">
        {name ? namePreview(name, count) : value.trim() ? "no usable name" : "original names"}
      </span>
      <button className="fc-btn" onClick={onCancel}>
        Cancel
      </button>
      <button className="fc-btn fc-btn--primary" onClick={() => onApply(value)}>
        Apply
      </button>
    </div>
  );
}
