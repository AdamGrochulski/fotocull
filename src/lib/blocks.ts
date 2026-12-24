/** Parts of a shoot, split where nobody took a photo for a while: the talks
 * of a day, the stops of a trip, the evenings of a party. Nothing is stored;
 * the grid draws a header above each. */

export interface Block {
  /** Photo indices, first and last (inclusive), in shooting order. */
  first: number;
  last: number;
  /** Earliest and latest time taken (ms, local), if any photo has one. */
  startMs?: number;
  endMs?: number;
}

/** Blocks of photos in list order, given each one's time taken. A photo
 * without a time stays in the block it's in, and a time earlier than the
 * block's latest (another camera, a clock off) never splits. */
export function timeBlocks(times: readonly (number | undefined)[], gapMin: number): { of: number[]; blocks: Block[] } {
  const of: number[] = [];
  const blocks: Block[] = [];
  const gap = gapMin * 60_000;
  let cur: Block | undefined;
  times.forEach((t, i) => {
    if (!cur || (t !== undefined && cur.endMs !== undefined && t - cur.endMs >= gap)) {
      cur = { first: i, last: i };
      blocks.push(cur);
    }
    cur.last = i;
    if (t !== undefined) {
      cur.startMs = cur.startMs === undefined ? t : Math.min(cur.startMs, t);
      cur.endMs = cur.endMs === undefined ? t : Math.max(cur.endMs, t);
    }
    of.push(blocks.length - 1);
  });
  return { of, blocks };
}

const clock = (ms: number) => new Date(ms).toISOString().slice(11, 16);

/** "10:02-11:40", "10:02" within a minute, or nothing without a time. */
export function timeRange({ startMs, endMs }: Pick<Block, "startMs" | "endMs">): string | undefined {
  if (startMs === undefined || endMs === undefined) return undefined;
  const [from, to] = [clock(startMs), clock(endMs)];
  return from === to && endMs - startMs < 60_000 ? from : `${from}-${to}`;
}

/** "Sat 5 Dec, 10:02-11:40", or with both days when a block runs past
 * midnight. Times are local, kept as UTC (see `parseLocal`). */
export function blockLabel(block: Pick<Block, "startMs" | "endMs">, lang: string): string | undefined {
  if (block.startMs === undefined || block.endMs === undefined) return undefined;
  const day = new Intl.DateTimeFormat(lang, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const sameDay = Math.floor(block.startMs / 86_400_000) === Math.floor(block.endMs / 86_400_000);
  return sameDay
    ? `${day.format(block.startMs)}, ${timeRange(block)}`
    : `${day.format(block.startMs)} ${clock(block.startMs)} - ${day.format(block.endMs)} ${clock(block.endMs)}`;
}
