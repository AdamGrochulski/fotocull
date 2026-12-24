import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { checkFolders, isOnSource } from "./fs";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => ({})) }));

describe("checkFolders", () => {
  beforeEach(() => void vi.mocked(invoke).mockClear());

  // The backend writes a test file only when it gets a source to compare with.
  it("never asks to test writing in the source", async () => {
    await checkFolders("/card", "/photos");
    expect(vi.mocked(invoke).mock.calls).toEqual([
      ["check_dir", { path: "/card", source: null }],
      ["check_dir", { path: "/photos", source: "/card" }],
    ]);
  });

  it("does not test writing in a destination without a source", async () => {
    expect((await checkFolders(null, "/photos")).source).toBeNull();
    expect(vi.mocked(invoke).mock.calls).toEqual([["check_dir", { path: "/photos", source: null }]]);
  });
});

describe("isOnSource", () => {
  it("knows the backend's code only", () => {
    expect(isOnSource("on source")).toBe(true);
    expect(isOnSource("Cannot write /photos/on source/a.csv: disk full")).toBe(false);
  });
});
