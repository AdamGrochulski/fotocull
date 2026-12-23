import { useEffect, useRef } from "react";
import { Icon } from "../../components/Icon";
import { useT } from "../../i18n";
import { CLIP_HIGH, CLIP_LOW, type Histogram } from "../../lib/analysis";
import "./HistogramPanel.css";

const W = 164;
const H = 72;
/** From this share of the pixels on, a clipped end is worth a look. */
const WARN_PCT = 1;

/** Per cent of the pixels clipped to black and to white. */
export function clippedShares(h: Histogram | null): { under: number; over: number } {
  if (!h || !h.total) return { under: 0, over: 0 };
  let under = 0;
  let over = 0;
  for (let i = 0; i <= CLIP_LOW; i++) under += h.luma[i];
  for (let i = CLIP_HIGH; i < 256; i++) over += h.luma[i];
  return { under: (under / h.total) * 100, over: (over / h.total) * 100 };
}

/** Luma as a grey area, R/G/B as lines; how much is clipped at each end. */
export function HistogramPanel({ histogram }: { histogram: Histogram | null }) {
  const t = useT().choose.histogram;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) drawHistogram(canvas, ctx, histogram);
  }, [histogram]);

  const { under, over } = clippedShares(histogram);
  return (
    <section className="histogram" aria-label={t.label}>
      <canvas ref={canvasRef} style={{ width: W, height: H }} />
      <div>
        <span className={under >= WARN_PCT ? "is-warn" : ""} title={t.shadows}>
          <Icon name="shadows" /> {t.percent(under)}
        </span>
        <span className={over >= WARN_PCT ? "is-warn" : ""} title={t.highlights}>
          {t.percent(over)} <Icon name="highlights" />
        </span>
      </div>
    </section>
  );
}

function drawHistogram(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, histogram: Histogram | null) {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!histogram) return;
  // Scale to the tallest bin away from the ends, so a clipped spike at 0 or
  // 255 doesn't flatten the rest (it runs off the top instead).
  let max = 1;
  for (const ch of [histogram.luma, histogram.r, histogram.g, histogram.b]) {
    for (let i = 1; i < 255; i++) max = Math.max(max, ch[i]);
  }
  const x = (i: number) => (i / 255) * W;
  const y = (n: number) => H - Math.min(1, n / max) * (H - 2);
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let i = 0; i < 256; i++) ctx.lineTo(x(i), y(histogram.luma[i]));
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fillStyle = "rgba(255, 255, 255, 0.26)";
  ctx.fill();
  ctx.lineWidth = 1;
  for (const [ch, colour] of [
    [histogram.r, "rgba(255, 90, 90, 0.85)"],
    [histogram.g, "rgba(90, 230, 130, 0.85)"],
    [histogram.b, "rgba(100, 150, 255, 0.85)"],
  ] as [Uint32Array, string][]) {
    ctx.beginPath();
    for (let i = 0; i < 256; i++) ctx.lineTo(x(i), y(ch[i]));
    ctx.strokeStyle = colour;
    ctx.stroke();
  }
}
