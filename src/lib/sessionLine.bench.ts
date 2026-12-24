import { test } from "vitest";
import { segments, type Mark } from "./sessionLine";

const marks = Array.from({ length: 6000 }, (_, i): Mark => (i % 3 ? (i % 2 ? "keep" : "reject") : "open"));

// `npx vitest bench --run --reporter=verbose` prints the times.
test("6000 photos", async ({ bench }) => {
  await bench("segments", () => void segments(marks, 1920)).run();
});
