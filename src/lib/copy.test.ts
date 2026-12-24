import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { copyMedia, emptyReport, mergeReports, runErrors, type CopyReport } from "./copy";
import { cancelWhile } from "./jobs";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

beforeEach(() => void vi.mocked(invoke).mockReset());

describe("copyMedia", () => {
  it("never starts a copy that was stopped before", async () => {
    const report = await copyMedia("/photos", "copy-1", [], [], () => true);
    expect(report.cancelled).toBe(true);
    expect(report.photos.copied).toBe(0);
    expect(invoke).not.toHaveBeenCalled();
    await copyMedia("/photos", "copy-1", [], [], () => false);
    expect(vi.mocked(invoke).mock.calls[0][0]).toBe("copy_media");
  });
});

describe("cancelWhile", () => {
  it("asks until the backend knows the job", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await cancelWhile("copy-1", () => true);
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("gives up once the job is over", async () => {
    let checks = 0;
    vi.mocked(invoke).mockResolvedValue(false);
    await cancelWhile("copy-1", () => ++checks < 3);
    expect(invoke).toHaveBeenCalledTimes(2);
  });
});

describe("mergeReports", () => {
  const failed = (...names: string[]): CopyReport => ({
    ...emptyReport(names.map((n) => `${n}: disk full`)),
    failed: names.map((n) => ({ hash: n, name: n, error: "disk full" })),
  });
  const copied = (...hashes: string[]): CopyReport => ({
    ...emptyReport(),
    copied: hashes.length,
    filesCopied: hashes.length,
    copiedHashes: hashes,
  });

  it("forgets an error once the item is copied", () => {
    const both = mergeReports(failed("a", "b"), copied("a"));
    expect(both.failed.map((f) => f.hash)).toEqual(["b"]);
    expect(both.errors).toEqual(["b: disk full"]);
    expect(mergeReports(both, copied("b")).errors).toEqual([]);
  });

  it("counts an item that failed twice once", () => {
    expect(mergeReports(failed("a"), failed("a")).errors).toEqual(["a: disk full"]);
  });

  it("drops what stopped an earlier run, keeps what stopped the last", () => {
    const gone = emptyReport(["Destination folder does not exist: /dest"]);
    expect(mergeReports(gone, copied("a")).errors).toEqual([]);
    expect(runErrors(mergeReports(failed("a"), gone))).toEqual(gone.errors);
    expect(runErrors(failed("a"))).toEqual([]);
    expect(runErrors(null)).toEqual([]);
  });

  it("whatever the runs, an item is failed only when its last try failed", () => {
    for (let seed = 1; seed <= 200; seed++) {
      let x = seed;
      const random = (n: number) => (x = (x * 48271) % 2147483647) % n;
      const last = new Map<string, boolean>();
      let sum: CopyReport | null = null;
      for (let run = 0; run < 5; run++) {
        const ok: string[] = [];
        const bad: string[] = [];
        for (const h of ["a", "b", "c", "d"]) {
          if (last.get(h) === true || random(3) === 0) continue;
          const good = random(2) === 0;
          (good ? ok : bad).push(h);
          last.set(h, good);
        }
        sum = mergeReports(sum, { ...failed(...bad), copied: ok.length, copiedHashes: ok });
      }
      const wrong = [...last].filter(([, good]) => !good).map(([h]) => h);
      expect(sum!.failed.map((f) => f.hash).sort()).toEqual(wrong.sort());
      expect(sum!.errors).toHaveLength(wrong.length);
      expect(sum!.copied).toBe(last.size - wrong.length);
    }
  });
});
