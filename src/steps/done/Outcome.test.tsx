// @vitest-environment jsdom
import { beforeEach, expect, it } from "vitest";
import { show } from "../../test/app";
import { exportReport, mockBackend } from "../../test/backend";
import { Outcome } from "./Outcome";

beforeEach(() => void mockBackend());
const lines = async (some: Parameters<typeof exportReport>[0], sent?: { photos: number; sizes: number }) => {
  const { container } = await show(<Outcome report={exportReport(some)} sent={sent} />);
  return [...container.querySelectorAll("p")].map((p) => p.textContent);
};

it("counts photos, and files only when they aren't all new", async () => {
  expect(await lines({ added: 8 }, { photos: 4, sizes: 2 })).toEqual(["4 photos exported in 2 sizes."]);
  expect(await lines({ added: 1 }, { photos: 1, sizes: 1 })).toEqual(["1 photo exported."]);
  expect(await lines({ added: 2, renamed: 1, removed: 3 }, { photos: 4, sizes: 2 })).toEqual([
    "4 photos exported in 2 sizes.",
    "Files: 2 written, 1 renamed, 3 deleted.",
  ]);
});

it("doesn't claim photos when it stopped half way", async () => {
  expect((await lines({ added: 3, cancelled: true }, { photos: 4, sizes: 2 }))[0]).toBe("Files: 3 written.");
  expect((await lines({ cancelled: true }, { photos: 4, sizes: 2 }))[0]).toBe("Nothing was written.");
});

it("says what it would do", async () => {
  expect(await lines({ added: 8, kept: 1 })).toEqual(["Files: 8 to write, 1 already there."]);
  expect(await lines({})).toEqual(["Nothing to write."]);
});
