/** Up to `max` neighbouring frames of a burst with `current` among them, as
 * near its middle as the ends allow: what comparing starts with. */
export function framesAround(frames: readonly number[], current: number, max: number): number[] {
  const at = frames.indexOf(current);
  if (at < 0 || max < 1) return [current];
  const from = Math.max(0, Math.min(at - Math.floor((max - 1) / 2), frames.length - max));
  return frames.slice(from, from + max);
}

/** What comparing starts with outside a burst: the current photo and the next
 * of the `count` that `shown` lets through; at the end, the one before. */
export function withNext(current: number, count: number, shown: (i: number) => boolean): number[] {
  for (let i = current + 1; i < count; i++) if (shown(i)) return [current, i];
  for (let i = current - 1; i >= 0; i--) if (shown(i)) return [i, current];
  return [current];
}

/** The photos to choose from for comparing: the burst and a few on each side
 * of the current one, those that `shown` lets through. */
export function pickable(
  burst: readonly number[],
  current: number,
  count: number,
  shown: (i: number) => boolean,
  radius = 3,
): number[] {
  const all = new Set(burst);
  for (let i = Math.max(0, current - radius); i <= Math.min(count - 1, current + radius); i++) all.add(i);
  return [...all].filter((i) => i === current || shown(i)).sort((a, b) => a - b);
}
