import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string, args: unknown) => invoke(cmd, args),
  convertFileSrc: (p: string) => `asset://${p}`,
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));

const { forgetPreviews, getPreview, previewMissing, requestPreviews } = await import("./previews");

const hash = "a".repeat(64);
const req = { hash, path: "/card/DSC00001.JPG" };

function answer() {
  invoke.mockImplementation(async (_cmd: string, args: { items: { hash: string }[] }) =>
    args.items.map((r) => ({
      hash: r.hash,
      info: { hash: r.hash, thumb: "t.jpg", preview: "p.jpg", width: 6000, height: 4000, overPct: 0, underPct: 0 },
    })),
  );
}

describe("previews", () => {
  beforeEach(() => {
    forgetPreviews();
    invoke.mockReset();
    answer();
  });

  it("asks the backend again after the cache was cleared", async () => {
    await requestPreviews([req]);
    await requestPreviews([req]);
    expect(invoke).toHaveBeenCalledTimes(1);

    forgetPreviews();
    expect(getPreview(hash)).toBeUndefined();
    await requestPreviews([req]);
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(getPreview(hash)?.preview).toBe("p.jpg");
  });

  it("makes a missing file again once, not in a loop", async () => {
    await requestPreviews([req]);
    previewMissing(hash, req.path);
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
    previewMissing(hash, req.path);
    previewMissing(hash, undefined);
    await new Promise((r) => setTimeout(r, 0));
    expect(invoke).toHaveBeenCalledTimes(2);
  });
});
