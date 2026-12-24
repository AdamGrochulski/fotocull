// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { forgetPreviews, requestPreviews } from "../lib/previews";
import { mockBackend } from "../test/backend";
import type { Photo } from "../types/photo";
import { usePhotoRatios } from "./usePhotoRatios";

const photo = (hash: string, orientation?: number): Photo => ({ baseName: hash, hash, sourceDir: "/card", meta: { orientation } });
const info = (hash: string, width: number, height: number) => ({
  hash,
  error: null,
  info: { hash, thumb: "t", preview: "p", width, height, overPct: 0, underPct: 0 },
});

beforeEach(() => act(forgetPreviews));
afterEach(cleanup);

it("goes by EXIF until the preview says", async () => {
  mockBackend({ commands: { get_previews: () => [info("a", 1600, 900), info("b", 0, 0)] } });
  const photos = [photo("a"), photo("b", 6), photo("c", 3)];
  const { result } = renderHook(() => usePhotoRatios(photos));
  expect(result.current).toEqual([1.5, 1 / 1.5, 1.5]);
  await act(() => requestPreviews([{ hash: "a", path: "/a" }, { hash: "b", path: "/b" }]));
  expect(result.current).toEqual([16 / 9, 1 / 1.5, 1.5]);
});

it("keeps the same array while nothing changes", async () => {
  mockBackend({ commands: { get_previews: () => [info("a", 3000, 2000)] } });
  const photos = [photo("a"), photo("b")];
  const { result } = renderHook(() => usePhotoRatios(photos));
  const before = result.current;
  await act(() => requestPreviews([{ hash: "a", path: "/a" }]));
  expect(result.current).toBe(before);
});
