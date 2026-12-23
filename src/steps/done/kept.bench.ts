import { test } from "vitest";
import type { Label, OrderedCategory } from "../../lib/labels";
import { countKept, groupKept, type Choices } from "./kept";

// A shoot of 6000 kept photos in 60 lectures.
const N = 6000;
const all = Array.from({ length: N }, (_, i) => i);
const choices: Choices = {
  photos: all.map((i) => ({ baseName: `p${i}`, hash: `h${i}`, jpgPath: `/c/${i}.JPG`, arwPath: `/c/${i}.ARW`, sourceDir: "/c" })),
  decisions: all.map((i) => ({ kind: "accept", newName: "", includeArw: i % 3 === 0 })),
  earlier: {},
  videos: [],
  videoDecisions: [],
  copyState: {},
};
const categories = Array.from({ length: 60 }, (_, k) => ({ id: `l${k}`, kind: "lecture", name: `${k}`, order: k }) as OrderedCategory);
const labels = all.map((i) => (i % 10 ? [{ id: `l${i % 60}`, auto: true } as Label] : []));
const times = all.map((i) => i * 5000);

test("6000 kept photos", async ({ bench }) => {
  await bench("groupKept", () => void groupKept(all, labels, categories, times, 30)).run();
  await bench("countKept", () => void countKept(choices, undefined)).run();
});
