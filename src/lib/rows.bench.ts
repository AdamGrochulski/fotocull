import { test } from "vitest";
import { layoutRows, moveByRows } from "./rows";

// A shoot of 6000 photos in 40 blocks, a fifth of them upright.
const sections = Array.from({ length: 40 }, (_, s) => ({
  ratios: Array.from({ length: 150 }, (_, i) => ((s + i) % 5 === 0 ? 2 / 3 : 1.5)),
}));
const options = { rowHeight: 128, gap: 6, headHeight: 34, sectionGap: 14 };
const layout = layoutRows(sections, 1880, options);

// `npx vitest bench --run --reporter=verbose` prints the times.
test("6000 photos", async ({ bench }) => {
  await bench("layoutRows", () => void layoutRows(sections, 1880, options)).run();
  await bench("moveByRows", () => void moveByRows(layout, 3000, 1)).run();
});
