import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { copyMedia } from "./copy";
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
