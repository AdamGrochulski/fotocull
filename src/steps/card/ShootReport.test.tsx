// @vitest-environment jsdom
import { beforeEach, expect, it } from "vitest";
import type { Photo } from "../../types/photo";
import { show } from "../../test/app";
import { mockBackend } from "../../test/backend";
import { ShootReport } from "./ShootReport";

beforeEach(() => void mockBackend());
/** 30 photos, `slow` of them at this many seconds. */
const shoot = (slow: number, exposureS: number) =>
  Array.from({ length: 30 }, (_, i): Photo => ({
    baseName: `p${i}`,
    jpgPath: `p${i}.jpg`,
    sourceDir: "/",
    hash: `h${i}`,
    meta: { exposureS: i < slow ? exposureS : 1 / 200, isoValue: 100 + i },
  }));
const shown = async (photos: Photo[]) => {
  const { container } = await show(<ShootReport photos={photos} />);
  return { red: container.querySelectorAll(".is-warn").length, fine: container.querySelector(".report-ok") !== null };
};

it("shows a figure in red only with a tip about it", async () => {
  // A third slower than 1/60 s, but nothing to advise.
  expect(await shown(shoot(10, 1 / 40))).toEqual({ red: 0, fine: true });
  expect(await shown(shoot(10, 1 / 10))).toEqual({ red: 1, fine: false });
});
