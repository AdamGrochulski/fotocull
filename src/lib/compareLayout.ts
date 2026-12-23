/** Columns for photos side by side: the number that shows them largest in
 * `width` x `height`, with `bar` pixels under each photo and `gap` between
 * them. Of two that show them alike, the one with more columns. */
export function compareColumns(
  ratios: readonly number[],
  width: number,
  height: number,
  { bar = 0, gap = 0 } = {},
): number {
  let best = Math.max(1, ratios.length);
  let bestArea = -1;
  for (let cols = best; cols >= 1; cols--) {
    const rows = Math.ceil(ratios.length / cols);
    const w = (width - gap * (cols - 1)) / cols;
    const h = (height - gap * (rows - 1)) / rows - bar;
    if (!(w > 0) || !(h > 0)) continue;
    // The smallest photo counts too: one big and one tiny don't compare.
    const areas = ratios.map((r) => fitted(r, w, h));
    const area = areas.reduce((a, b) => a + b, 0) + Math.min(...areas);
    if (area > bestArea * 1.001) [best, bestArea] = [cols, area];
  }
  return best;
}

function fitted(ratio: number, w: number, h: number): number {
  const r = ratio > 0 && Number.isFinite(ratio) ? ratio : 1.5;
  const shown = Math.min(w, h * r);
  return (shown * shown) / r;
}
