import {
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { centreOf, isTiles, layoutRows, moveByRows, rowAtY, type RowsLayout, type TileRow } from "../lib/rows";
import "./PhotoRows.css";

export interface PhotoSection<T> {
  key: string;
  /** What stands above its photos; without it they just start a new row. */
  head?: ReactNode;
  items: readonly T[];
}

export type RowMove = "left" | "right" | "up" | "down" | "pageUp" | "pageDown" | "first" | "last";

/** Positions count through all sections: the third photo of the second section
 * follows the last of the first. */
export interface PhotoRowsHandle {
  /** The position one move away from `pos`; `pos` itself at the end. Up and
   * down keep to the column the moves began in. */
  move: (pos: number, dir: RowMove) => number;
  /** Bring a photo into view: just in, or to the middle. */
  scrollTo: (pos: number, where?: "nearest" | "center") => void;
}

export interface PhotoRowsProps<T> {
  /** Keep the same array until its content changes: the layout follows it. */
  sections: readonly PhotoSection<T>[];
  itemKey: (item: T) => string | number;
  /** Width / height of a photo. A new function lays everything out again. */
  ratio: (item: T) => number;
  /** The tile, filling its box: the picture with `object-fit: cover`. */
  renderItem: (item: T, pos: number) => ReactNode;
  /** Name of the list, read aloud. */
  label: string;
  rowHeight?: number;
  gap?: number;
  /** Start with this position in the middle. */
  startAt?: number;
  /** The photos on the screen changed (ask for their previews here). */
  onVisible?: (items: T[]) => void;
  /** Shown when there is no photo at all. */
  empty?: ReactNode;
  ref?: Ref<PhotoRowsHandle>;
}

const HEAD = 34;
const SECTION_GAP = 14;
/** Above and below the visible part, so scrolling shows no gaps. */
const OVERSCAN_PX = 400;
const PAD = 10;

/** Rows [first, last] to draw. */
interface Range {
  first: number;
  last: number;
}

/**
 * Photos in rows of one height and their own proportions, under section
 * headings. Only the rows near the screen exist, so thousands are fine. It
 * knows nothing of selection or decisions: the tile and the keys are the
 * caller's, `ref` tells where a move leads.
 */
export function PhotoRows<T>({
  sections,
  itemKey,
  ratio,
  renderItem,
  label,
  rowHeight = 128,
  gap = 6,
  startAt,
  onVisible,
  empty,
  ref,
}: PhotoRowsProps<T>) {
  const scroller = useRef<HTMLDivElement>(null);
  // Until it is measured (never, in tests) a plausible size.
  const [box, setBox] = useState({ w: 1000, h: 700 });
  const items = useMemo(() => sections.flatMap((s) => s.items), [sections]);
  const bySection = useMemo(
    () => sections.map((s) => ({ ratios: s.items.map(ratio), bare: s.head === undefined })),
    [sections, ratio],
  );
  const layout = useMemo(
    () => layoutRows(bySection, box.w, { rowHeight, gap, headHeight: HEAD, sectionGap: SECTION_GAP }),
    [bySection, box.w, rowHeight, gap],
  );

  const rangeAt = useCallback(
    (y: number): Range => ({
      first: rowAtY(layout.rows, y - PAD - OVERSCAN_PX),
      last: rowAtY(layout.rows, y - PAD + box.h + OVERSCAN_PX),
    }),
    [layout, box.h],
  );
  const [scrolled, setScrolled] = useState<{ range: Range; of: RowsLayout } | null>(null);
  // Worked out again for a new layout; scrolling within it only when rows change.
  const range = scrolled?.of === layout ? scrolled.range : rangeAt(scroller.current?.scrollTop ?? 0);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth - 2 * PAD;
      if (w <= 0) return;
      setBox((b) => (b.w === w && b.h === el.clientHeight ? b : { w, h: el.clientHeight }));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);

  function onScroll() {
    const y = scroller.current?.scrollTop ?? 0;
    anchor.current = anchorAt(layout, items, itemKey, y - PAD);
    const next = rangeAt(y);
    if (next.first !== range.first || next.last !== range.last || scrolled?.of !== layout) {
      setScrolled({ range: next, of: layout });
    }
  }

  // A new layout (a wider window, proportions that arrived) keeps the photo at
  // the top where it was.
  const anchor = useRef<Anchor | null>(null);
  const started = useRef(false);
  useLayoutEffect(() => {
    const el = scroller.current;
    // Laid out for the width it really has?
    if (!el || el.clientWidth - 2 * PAD !== box.w) return;
    if (!started.current) {
      started.current = true;
      if (startAt !== undefined) scrollTo(startAt, "center");
      return;
    }
    const a = anchor.current;
    const pos = a ? items.findIndex((it) => itemKey(it) === a.key) : -1;
    if (a && pos >= 0) {
      const y = layout.rows[layout.rowOf[pos]].top + a.offset + PAD;
      if (Math.abs(y - el.scrollTop) > 1) el.scrollTop = y;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout]);

  function scrollTo(pos: number, where: "nearest" | "center" = "nearest") {
    const el = scroller.current;
    const at = layout.rowOf[pos];
    if (!el || at === undefined) return;
    const row = layout.rows[at];
    const above = layout.rows[at - 1];
    // With the heading, when it opens a section.
    const top = (above && !isTiles(above) ? above.top : row.top) + PAD;
    const bottom = row.top + row.height + PAD;
    const h = el.clientHeight;
    if (where === "center") el.scrollTop = Math.max(0, row.top + PAD - (h - row.height) / 2);
    else if (top - gap < el.scrollTop) el.scrollTop = Math.max(0, top - PAD);
    else if (bottom > el.scrollTop + h) el.scrollTop = bottom + PAD - h;
  }

  /** Where the last move up or down led, and the column it keeps to. */
  const column = useRef<{ pos: number; x: number } | null>(null);
  function move(pos: number, dir: RowMove): number {
    const last = items.length - 1;
    if (last < 0) return pos;
    if (dir === "left") return Math.max(0, pos - 1);
    if (dir === "right") return Math.min(last, pos + 1);
    if (dir === "first") return 0;
    if (dir === "last") return last;
    const page = Math.max(1, Math.floor(box.h / (rowHeight + gap)) - 1);
    const steps = { up: -1, down: 1, pageUp: -page, pageDown: page }[dir];
    const x = column.current?.pos === pos ? column.current.x : centreOf(layout, pos);
    const to = moveByRows(layout, pos, steps, x);
    column.current = { pos: to, x };
    return to;
  }
  useImperativeHandle(ref, () => ({ move, scrollTo }));

  const shown = layout.rows.slice(range.first, range.last + 1);
  const tiles = shown.filter(isTiles);
  const from = tiles[0]?.from ?? 0;
  const to = tiles[tiles.length - 1]?.to ?? 0;
  const visible = useRef(onVisible);
  visible.current = onVisible;
  useEffect(() => {
    if (to > from) visible.current?.(items.slice(from, to));
  }, [items, from, to]);

  return (
    <div className="ui-rows" ref={scroller} onScroll={onScroll}>
      {items.length === 0 ? (
        empty
      ) : (
        <div className="ui-rows__canvas" role="list" aria-label={label} style={{ height: layout.height + 2 * PAD }}>
          {shown.map((row) =>
            isTiles(row) ? (
              tilesOf(row).map(({ pos, left, width }) => (
                <div
                  key={itemKey(items[pos])}
                  className="ui-rows__tile"
                  role="listitem"
                  aria-posinset={pos + 1}
                  aria-setsize={items.length}
                  style={{ top: row.top + PAD, left: left + PAD, width, height: row.height }}
                >
                  {renderItem(items[pos], pos)}
                </div>
              ))
            ) : (
              <div
                key={`head-${sections[row.section].key}`}
                className="ui-rows__head"
                style={{ top: row.top + PAD, height: row.height }}
              >
                {sections[row.section].head}
              </div>
            ),
          )}
        </div>
      )}
    </div>
  );
}

function tilesOf(row: TileRow) {
  return row.left.map((left, k) => ({ pos: row.from + k, left, width: row.width[k] }));
}

/** The photo at the top of the view and how far the view is into its row. */
interface Anchor {
  key: string | number;
  offset: number;
}

function anchorAt<T>(layout: RowsLayout, items: readonly T[], itemKey: (item: T) => string | number, y: number): Anchor | null {
  if (y <= 0) return null; // at the top it stays at the top
  for (let i = rowAtY(layout.rows, y); i < layout.rows.length; i++) {
    const row = layout.rows[i];
    if (isTiles(row)) return { key: itemKey(items[row.from]), offset: y - row.top };
  }
  return null;
}
