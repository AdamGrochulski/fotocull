import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (cmd: string) => invoke(cmd) }));

const { findCards, watchCards } = await import("./cards");

const a = { id: "1A2B-3C4D", path: "E:\\", label: "SONY" };
const b = { id: "F: 1", path: "F:\\", label: null };

/** Just enough of a document: the tests run without a DOM. */
class FakeDocument extends EventTarget {
  hidden = false;
  listeners = 0;
  addEventListener(...args: Parameters<EventTarget["addEventListener"]>) {
    this.listeners++;
    super.addEventListener(...args);
  }
  removeEventListener(...args: Parameters<EventTarget["removeEventListener"]>) {
    this.listeners--;
    super.removeEventListener(...args);
  }
  show(visible: boolean) {
    this.hidden = !visible;
    this.dispatchEvent(new Event("visibilitychange"));
  }
}

const found = (cards: unknown[], busy = false) => ({ cards, busy });

describe("cards", () => {
  let doc: FakeDocument;
  let stop = () => {};

  beforeEach(() => {
    vi.useFakeTimers();
    doc = new FakeDocument();
    vi.stubGlobal("document", doc);
    invoke.mockReset();
    invoke.mockResolvedValue(found([]));
  });

  afterEach(() => {
    stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

  it("asks the backend", async () => {
    invoke.mockResolvedValue(found([a]));
    expect(await findCards()).toEqual({ cards: [a], busy: false });
    expect(invoke).toHaveBeenCalledWith("find_cards");
  });

  it("reports the first check and then only changes", async () => {
    const cb = vi.fn();
    stop = watchCards(cb);
    await tick();
    expect(cb.mock.calls).toEqual([[[]]]);
    await tick(4000);
    expect(invoke).toHaveBeenCalledTimes(3);
    expect(cb).toHaveBeenCalledTimes(1);

    invoke.mockImplementation(async () => found([{ ...a }]));
    await tick(6000);
    expect(invoke).toHaveBeenCalledTimes(6);
    expect(cb.mock.calls.slice(1)).toEqual([[[a]]]);

    // Each differs from the one before in one thing only.
    const steps = [[a, b], [a, { ...b, label: "NEW" }], [{ ...a, id: "other" }], [{ ...a, id: "other", path: "G:\\" }], []];
    for (const step of steps) {
      invoke.mockResolvedValue(found(step));
      await tick(4000);
    }
    expect(cb.mock.calls.slice(2)).toEqual(steps.map((step) => [step]));
  });

  it("holds back an empty first list while drives are busy", async () => {
    invoke.mockResolvedValue(found([], true));
    const cb = vi.fn();
    stop = watchCards(cb);
    await tick(2000);
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(cb).not.toHaveBeenCalled();
    invoke.mockResolvedValue(found([a]));
    await tick(2000);
    expect(cb.mock.calls).toEqual([[[a]]]);
  });

  it("holds it back for a few seconds only, and only the first", async () => {
    invoke.mockResolvedValue(found([], true));
    const cb = vi.fn();
    stop = watchCards(cb);
    await tick(3999);
    expect(cb).not.toHaveBeenCalled();
    await tick(1);
    expect(cb.mock.calls).toEqual([[[]]]);
    invoke.mockResolvedValue(found([a], true));
    await tick(2000);
    invoke.mockResolvedValue(found([], true));
    await tick(2000);
    expect(cb.mock.calls.slice(1)).toEqual([[[a]], [[]]]);
  });

  it("never overlaps a slow check", async () => {
    let finish = (_: unknown) => {};
    invoke.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    const cb = vi.fn();
    stop = watchCards(cb);
    await tick(10_000);
    doc.show(false);
    doc.show(true);
    await tick(10_000);
    expect(invoke).toHaveBeenCalledTimes(1);

    finish(found([a]));
    await tick(1999);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledTimes(1);
    await tick(1);
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("pauses while hidden and checks at once when shown", async () => {
    stop = watchCards(vi.fn());
    await tick();
    doc.show(false);
    await tick(10_000);
    expect(invoke).toHaveBeenCalledTimes(1);
    doc.show(true);
    expect(invoke).toHaveBeenCalledTimes(2);
    await tick(2000);
    expect(invoke).toHaveBeenCalledTimes(3);
  });

  it("starts when a hidden window is shown", async () => {
    doc.hidden = true;
    stop = watchCards(vi.fn());
    await tick(5000);
    expect(invoke).not.toHaveBeenCalled();
    doc.show(true);
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("keeps the last list when a check fails", async () => {
    invoke.mockResolvedValue(found([a]));
    const cb = vi.fn();
    stop = watchCards(cb);
    await tick();
    invoke.mockRejectedValue("gone");
    await tick(2000);
    invoke.mockResolvedValue(found([a]));
    await tick(2000);
    expect(invoke).toHaveBeenCalledTimes(3);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("reports none when the first check fails", async () => {
    invoke.mockRejectedValue("gone");
    const cb = vi.fn();
    stop = watchCards(cb);
    await tick();
    expect(cb.mock.calls).toEqual([[[]]]);
  });

  it("stops, also in the middle of a check", async () => {
    let finish = (_: unknown) => {};
    invoke.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    const cb = vi.fn();
    stop = watchCards(cb);
    stop();
    expect(doc.listeners).toBe(0);
    finish(found([a]));
    await tick(5000);
    doc.show(true);
    expect(cb).not.toHaveBeenCalled();
    expect(invoke).toHaveBeenCalledTimes(1);
    stop = () => {};
  });
});
