/** Up to `max` neighbouring frames of a burst with `current` among them, as
 * near its middle as the ends allow: what comparing starts with. */
export function framesAround(frames: readonly number[], current: number, max: number): number[] {
  const at = frames.indexOf(current);
  if (at < 0 || max < 1) return [current];
  const from = Math.max(0, Math.min(at - Math.floor((max - 1) / 2), frames.length - max));
  return frames.slice(from, from + max);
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
