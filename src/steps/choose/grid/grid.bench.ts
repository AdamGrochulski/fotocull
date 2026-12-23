import { test } from "vitest";
import { orderCategories, type Label, type Slot } from "../../../lib/labels";
import { layoutRows } from "../../../lib/rows";
import { buildItems, positions } from "./model";
import { partsByLecture, sectionsOf } from "./sections";

/** What a decision or a filter works out again, for a full card. */
const N = 6000;
const MINUTE = 60_000;
const times = Array.from({ length: N }, (_, i) => i * 6000);
const slots: Slot[] = Array.from({ length: 12 }, (_, k) => ({
  id: `l${k}`,
  startMs: k * 50 * MINUTE,
  endMs: (k * 50 + 40) * MINUTE,
  dayMs: 0,
}));
const categories = orderCategories(
  Object.fromEntries(slots.map((s, order) => [s.id, { kind: "lecture" as const, name: s.id, order }])),
);
const labels = times.map((ms): Label[] =>
  slots.filter((s) => s.startMs <= ms && ms <= s.endMs).map((s) => ({ id: s.id, auto: true })),
);
const bursts: number[][] = [];
for (let i = 0; i < N; ) bursts.push(Array.from({ length: Math.min(N - i, 1 + (i % 4)) }, () => i++));

const items = buildItems(bursts, () => true, true, new Set());
const parts = partsByLecture(times, labels, categories, slots);
const ratios = sectionsOf(items, parts).map((s) => ({
  ratios: s.items.map((it) => (it.index % 5 ? 1.5 : 2 / 3)),
}));

const options = { rowHeight: 128, foot: 5, gap: 6, headHeight: 34, sectionGap: 14 };

// `npx vitest bench --run --reporter=verbose` prints the times.
test("the grid with 6000 photos", async ({ bench }) => {
  await bench("tiles", () => void positions(buildItems(bursts, () => true, true, new Set()))).run();
  await bench("headings", () => void partsByLecture(times, labels, categories, slots)).run();
  await bench("tiles under headings", () => void sectionsOf(items, parts)).run();
  await bench("rows", () => void layoutRows(ratios, 1900, options)).run();
});
