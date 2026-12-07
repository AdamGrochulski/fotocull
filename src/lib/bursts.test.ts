import { describe, expect, it } from "vitest";
import type { Photo } from "../types/photo";
import { burstGroups, captureMs } from "./bursts";

function shot(capturedAt?: string): Photo {
  return { baseName: "DSC", sourceDir: "/card", meta: capturedAt ? { capturedAt } : null };
}

describe("captureMs", () => {
  it("reads sub-second digits as a fraction", () => {
    const base = captureMs(shot("2026-10-13T18:00:00"))!;
    expect(captureMs(shot("2026-10-13T18:00:00.5"))).toBe(base + 500);
    expect(captureMs(shot("2026-10-13T18:00:00.12"))).toBe(base + 120);
  });

  it("is undefined without a usable time", () => {
    expect(captureMs(shot())).toBeUndefined();
    expect(captureMs(shot("not a date"))).toBeUndefined();
  });
});

describe("burstGroups", () => {
  it("joins frames at most the gap apart", () => {
    const photos = [
      shot("2026-10-13T18:00:00"),
      shot("2026-10-13T18:00:01"),
      shot("2026-10-13T18:00:03"),
      shot("2026-10-13T18:00:10"),
    ];
    expect(burstGroups(photos)).toEqual([[0, 1, 2], [3]]);
    expect(burstGroups(photos, 1000)).toEqual([[0, 1], [2], [3]]);
  });

  it("never joins photos without a capture time", () => {
    const photos = [shot("2026-10-13T18:00:00"), shot(), shot("2026-10-13T18:00:00")];
    expect(burstGroups(photos)).toEqual([[0], [1], [2]]);
  });

  it("starts a new group when time goes backwards", () => {
    const photos = [shot("2026-10-13T18:00:05"), shot("2026-10-13T18:00:04")];
    expect(burstGroups(photos)).toEqual([[0], [1]]);
  });
});
