import { describe, expect, it } from "vitest";
import type { DirStatus } from "../types/fs";
import { canScan, folderNote, folderProblem } from "./folders";

const source: DirStatus = { exists: true, isDir: true, readable: true, writable: null, overlaps: false };
const dest: DirStatus = { ...source, writable: true };

describe("folderProblem", () => {
  it("names the first thing wrong", () => {
    expect(folderProblem("source", source)).toBeNull();
    expect(folderProblem("dest", dest)).toBeNull();
    expect(folderProblem("source", { ...source, exists: false, isDir: false, readable: false })).toBe("notFound");
    expect(folderProblem("dest", { ...dest, isDir: false, writable: false })).toBe("notDir");
    expect(folderProblem("source", { ...source, readable: false })).toBe("noRead");
    expect(folderProblem("dest", { ...dest, writable: false })).toBe("noWrite");
  });

  it("puts the overlap with the source first, on the destination only", () => {
    const s = { ...dest, overlaps: true, writable: null };
    expect(folderProblem("dest", s)).toBe("overlap");
    expect(folderProblem("dest", { ...s, exists: false, isDir: false })).toBe("overlap");
    expect(folderProblem("source", s)).toBeNull();
  });

  it("has nothing against a destination not tested yet", () => {
    expect(folderProblem("dest", { ...dest, writable: null })).toBeNull();
  });
});

describe("folderNote", () => {
  it("says OK only when everything was checked", () => {
    expect(folderNote("source", null)).toBe("checking");
    expect(folderNote("source", source)).toBe("ok");
    expect(folderNote("dest", dest)).toBe("ok");
    expect(folderNote("dest", { ...dest, writable: null })).toBe("untested");
    expect(folderNote("dest", { ...dest, writable: false })).toBe("noWrite");
    expect(folderNote("dest", { ...dest, writable: null, overlaps: true })).toBe("overlap");
  });
});

describe("canScan", () => {
  it("needs both folders good and the destination tested", () => {
    expect(canScan(source, dest)).toBe(true);
    expect(canScan(null, dest)).toBe(false);
    expect(canScan(source, null)).toBe(false);
    expect(canScan({ ...source, readable: false }, dest)).toBe(false);
    expect(canScan(source, { ...dest, writable: null })).toBe(false);
    expect(canScan(source, { ...dest, writable: false })).toBe(false);
    expect(canScan(source, { ...dest, writable: null, overlaps: true })).toBe(false);
  });
});
