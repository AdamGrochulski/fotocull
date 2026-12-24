import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../i18n";
import { markerAt, photoAt, segments, type Mark } from "../../lib/sessionLine";
import { SessionLineSlot } from "../../shell/slots";
import type { Decision } from "../../types/review";
import "./SessionLine.css";

/** Pixels from the top and height of each mark: told apart by shape too. */
const SHAPE: Record<Mark, [y: number, h: number]> = { keep: [0, 6], open: [2, 2], reject: [3, 3] };
const HEIGHT = 6;

const markFor = (d: Decision | undefined): Mark => (!d ? "open" : d.kind === "accept" ? "keep" : "reject");

/**
 * The session line: a tall green segment for a kept photo, a low red one for a
 * rejected one, a thin grey one for the rest, white for the current. Drawn on
 * a canvas; a click goes to the photo there.
 */
export const SessionLine = memo(function SessionLine({
  items,
  decisions,
  current,
  onGo,
}: {
  /** Indexes into `decisions`, in order: what the line stands for. */
  items: readonly number[];
  decisions: readonly (Decision | undefined)[];
  current: number;
  onGo: (index: number) => void;
}) {
  const t = useT().choose.line;
  const box = useRef<HTMLDivElement>(null);
  const marksCanvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);

  const marks = useMemo(() => items.map((i) => markFor(decisions[i])), [items, decisions]);
  const kept = useMemo(() => marks.filter((m) => m === "keep").length, [marks]);
  const rejected = useMemo(() => marks.filter((m) => m === "reject").length, [marks]);

  useEffect(() => {
    const canvas = marksCanvas.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !width) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(HEIGHT * dpr);
    ctx.scale(dpr, dpr);
    const css = getComputedStyle(canvas);
    const colour: Record<Mark, string> = {
      keep: css.getPropertyValue("--fc-keep"),
      reject: css.getPropertyValue("--fc-reject"),
      open: css.getPropertyValue("--fc-open"),
    };
    for (const { x, w, mark } of segments(marks, width)) {
      const [y, h] = SHAPE[mark];
      ctx.fillStyle = colour[mark];
      ctx.fillRect(x, y, w, h);
    }
  }, [marks, width]);

  // The current photo is an element of its own: moving redraws nothing.
  const pos = useMemo(() => new Map(items.map((i, k) => [i, k])), [items]).get(current);
  const at = pos === undefined || !width ? null : markerAt(pos, items.length, width);

  const under = (e: React.MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return photoAt(e.clientX - r.left, r.width, items.length);
  };
  return (
    <SessionLineSlot>
      <div
        ref={box}
        className="session-line"
        role="img"
        aria-label={t.summary(items.length, kept, rejected)}
        onClick={(e) => {
          const k = under(e);
          if (k !== undefined) onGo(items[k]);
        }}
        onPointerMove={(e) => {
          const k = under(e);
          if (k !== undefined) e.currentTarget.title = t.goTo(k + 1);
        }}
      >
        <canvas ref={marksCanvas} />
        {at && <i style={{ width: at.w, transform: `translateX(${at.x}px)` }} />}
      </div>
    </SessionLineSlot>
  );
});
