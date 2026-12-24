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
import { centreOf, isTiles, layoutRows, moveByRows, rowAtY, rowHeightFor, startOf, type RowsLayout, type TileRow } from "../lib/rows";
import "./PhotoRows.css";

export interface PhotoSection<T> {
  key: string;
  /** What stands above its photos; without it they just start a new row. */
  head?: ReactNode;
  items: readonly T[];
}

export type RowMove = "left" | "right" | "up" | "down" | "pageUp" | "pageDown" | "first" | "last";

/** The keys of the moves. */
export const ROW_KEYS: Readonly<Record<string, RowMove>> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
  PageUp: "pageUp",
  PageDown: "pageDown",
  Home: "first",
  End: "last",
};

/** Positions count through all sections: the third photo of the second section
 * follows the last of the first. */
export interface PhotoRowsHandle {
  /** The position one move away from `pos`; `pos` itself at the end. Up and
   * down keep to the column the moves began in. */
  move: (pos: number, dir: RowMove) => number;
  /** Bring a photo into view: just in, or near the middle with nothing cut at
   * the top. */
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
  /** Height of the pictures; left out it grows with the window. */
  rowHeight?: number;
  /** Room for the caller under each picture, inside the tile. */
  foot?: number;
  gap?: number;
  /** Start with this position in the middle. */
  startAt?: number;
  /** Where it is scrolled to, kept by the caller while the list is away. With
   * a place in it the list starts there, moved only if `startAt` is out of
   * sight. */
  place?: { current: number | null };
  /** The photo the user is at. If it is in sight, a new layout (another width,
   * proportions that arrived) leaves it there. */
  current?: number;
  /** The photos on the screen changed (ask for their previews here). */
  onVisible?: (items: T[]) => void;
  /** Shown when there is no photo at all. */
  empty?: ReactNode;
  ref?: Ref<PhotoRowsHandle>;
}

const HEAD = 34;
const SECTION_GAP = 14;
/** Above and below the visible part, so scrolling shows no gaps. */
const OVERSCAN_PX = 280;
const PAD = 10;
/** Room above the first row when there is more further up. */
const EDGE = 3;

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
  rowHeight: givenHeight,
  foot = 0,
  gap = 6,
  startAt,
  place,
  current,
  onVisible,
  empty,
  ref,
}: PhotoRowsProps<T>) {
  const scroller = useRef<HTMLDivElement>(null);
  // Until it is measured (never, in tests) a plausible size.
  const [box, setBox] = useState({ w: 1000, h: 700, window: window.innerWidth });
  const rowHeight = givenHeight ?? rowHeightFor(box.window);
  const items = useMemo(() => sections.flatMap((s) => s.items), [sections]);
  const bySection = useMemo(
    () => sections.map((s) => ({ ratios: s.items.map(ratio), bare: s.head === undefined })),
    [sections, ratio],
  );
  const layout = useMemo(
    () => layoutRows(bySection, box.w, { rowHeight, foot, gap, headHeight: HEAD, sectionGap: SECTION_GAP }),
    [bySection, box.w, rowHeight, foot, gap],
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
      const next = { w, h: el.clientHeight, window: window.innerWidth };
      setBox((b) => (b.w === w && b.h === next.h && b.window === next.window ? b : next));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);

  function onScroll() {
    const y = scroller.current?.scrollTop ?? 0;
    if (place) place.current = y;
    drawn.current.y = y;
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
      const before = place?.current ?? null;
      if (before !== null) el.scrollTop = before;
      if (startAt !== undefined) scrollTo(startAt, before === null ? "center" : "nearest");
      return;
    }
    const a = anchor.current;
    const pos = a ? items.findIndex((it) => itemKey(it) === a.key) : -1;
    const { layout: old, current: at, y: seen } = drawn.current;
    const row = at === undefined ? undefined : old.rows[old.rowOf[at]];
    const inSight = row && row.top + PAD < seen + box.h && row.top + row.height + PAD > seen;
    if (a && pos >= 0) {
      const y = layout.rows[layout.rowOf[pos]].top + a.offset + PAD;
      if (Math.abs(y - el.scrollTop) > 1) el.scrollTop = y;
    }
    if (inSight && current !== undefined) scrollTo(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout]);
  /** What was on the screen before this render. */
  const drawn = useRef({ layout, current, y: 0 });
  useLayoutEffect(() => {
    // Not read from the page: that would lay it out on every key press.
    drawn.current = { layout, current, y: drawn.current.y };
  });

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
    let y = el.scrollTop;
    if (where === "center") {
      const start = startOf(layout, at, h - 2 * PAD);
      // Closer to the edge than at the very top: no sliver of a heading above.
      y = start > 0 ? start + PAD - EDGE : 0;
    }
    else if (top - gap < y) y = Math.max(0, top - PAD);
    else if (bottom > y + h) y = bottom + PAD - h;
    if (y !== el.scrollTop) el.scrollTop = y;
    drawn.current.y = y;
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
    const page = Math.max(1, Math.floor(box.h / (rowHeight + foot + gap)) - 1);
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
