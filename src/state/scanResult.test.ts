import { describe, expect, it } from "vitest";
import type { IndexResult } from "../lib/index";
import type { Photo } from "../types/photo";
import { byPath, sortClips, sortPhotos } from "./scanResult";

const photo = (name: string, dir = "/a", arw = true): Photo => ({
  baseName: name,
  jpgPath: `${dir}/${name}.JPG`,
  arwPath: arw ? `${dir}/${name}.ARW` : undefined,
  sourceDir: dir,
});
const indexed = (path: string, hash: string | null, more: Partial<IndexResult> = {}): IndexResult => ({
  path,
  hash,
  copied: null,
  meta: null,
  error: null,
  ...more,
});
const rejected = { kind: "reject" as const, includeArw: false, newName: "" };

describe("sortPhotos", () => {
  it("is empty for an empty card", () => {
    expect(sortPhotos([], byPath([]), {})).toEqual({ listed: [], earlier: {}, skipped: 0, dupes: 0, bad: [] });
  });

  it("takes each content once, with its ARW, by the time it was shot", () => {
    const meta = (capturedAt: string) => ({ meta: { capturedAt, orientation: 1 } as IndexResult["meta"] });
    const index = byPath([
      indexed("/a/1.JPG", "x", meta("2026-01-01T10:00:00")),
      indexed("/b/1.JPG", "x", meta("2026-01-01T10:00:00")),
      indexed("/a/2.JPG", "y", meta("2026-01-01T09:00:00")),
      indexed("/a/3.JPG", null, { error: "broken" }),
    ]);
    const { listed, dupes, bad } = sortPhotos([photo("1", "/a", false), photo("1", "/b"), photo("2"), photo("3")], index, {});
    expect(listed.map((p) => [p.hash, p.arwPath])).toEqual([["y", "/a/2.ARW"], ["x", "/b/1.ARW"]]);
    expect(dupes).toBe(1);
    expect(bad).toEqual([{ path: "/a/3.JPG", error: "broken" }]);
  });

  it("says what was handled in an earlier session", () => {
    const index = byPath([
      indexed("/a/1.JPG", "1", { copied: { hasArw: true } as IndexResult["copied"] }),
      indexed("/a/2.JPG", "2", { copied: { hasArw: false } as IndexResult["copied"] }),
      indexed("/a/3.JPG", "3"),
      indexed("/a/4.JPG", "4"),
    ]);
    const { listed, earlier, skipped } = sortPhotos(["1", "2", "3", "4"].map((n) => photo(n)), index, { "3": rejected });
    expect(listed).toHaveLength(4);
    expect(earlier).toEqual({ "1": "copied", "2": "noRaw", "3": "rejected" });
    expect(skipped).toBe(3);
  });
});

describe("sortClips", () => {
  it("leaves out copies, rejects, repeats and what can't be read", () => {
    const clip = (n: string) => ({ baseName: n, path: `/a/${n}.MP4`, sourceDir: "/a" });
    const index = byPath([
      indexed("/a/1.MP4", "1"),
      indexed("/a/2.MP4", "1"),
      indexed("/a/3.MP4", "3"),
      indexed("/a/4.MP4", "4", { copied: { hasArw: false } as IndexResult["copied"] }),
    ]);
    const out = sortClips(["1", "2", "3", "4", "5"].map(clip), index, { "3": rejected });
    expect(out.remaining.map((c) => c.hash)).toEqual(["1"]);
    expect([out.skipped, out.dupes, out.bad]).toEqual([2, 1, [{ path: "/a/5.MP4", error: "not indexed" }]]);
  });
});
