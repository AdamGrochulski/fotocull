import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mayQuit, savedWithin, type QuitSteps } from "./leaving";

describe("savedWithin", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("passes on the result of the save", async () => {
    expect(await savedWithin(Promise.resolve(true), 3000)).toBe(true);
    expect(await savedWithin(Promise.resolve(false), 3000)).toBe(false);
    expect(await savedWithin(Promise.reject(new Error("offline")), 3000)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives up on a stuck save", async () => {
    const result = savedWithin(new Promise<boolean>(() => {}), 3000);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await result).toBe(false);
  });
});

describe("mayQuit", () => {
  /** Steps that log their names; `answers` override what they return. */
  function steps(answers: Partial<Record<keyof QuitSteps, boolean>>) {
    const log: string[] = [];
    const step = (name: keyof QuitSteps) => async () => {
      log.push(name);
      return answers[name] ?? false;
    };
    const all: QuitSteps = {
      copying: () => answers.copying ?? false,
      askStopCopy: step("askStopCopy"),
      stopCopy: async () => void log.push("stopCopy"),
      save: step("save"),
      askLose: step("askLose"),
    };
    return { all, log };
  }

  it("closes without a question when everything is saved", async () => {
    const { all, log } = steps({ save: true });
    expect(await mayQuit(all)).toBe(true);
    expect(log).toEqual(["save"]);
  });

  it("asks when decisions are unsaved, and does as told", async () => {
    const keep = steps({ save: false, askLose: false });
    expect(await mayQuit(keep.all)).toBe(false);
    expect(keep.log).toEqual(["save", "askLose"]);
    expect(await mayQuit(steps({ save: false, askLose: true }).all)).toBe(true);
  });

  it("keeps a running copy going unless told to stop it", async () => {
    const { all, log } = steps({ copying: true, askStopCopy: false });
    expect(await mayQuit(all)).toBe(false);
    expect(log).toEqual(["askStopCopy"]);
  });

  it("saves after stopping the copy, and asks if that failed", async () => {
    const { all, log } = steps({ copying: true, askStopCopy: true, save: false, askLose: false });
    expect(await mayQuit(all)).toBe(false);
    expect(log).toEqual(["askStopCopy", "stopCopy", "save", "askLose"]);
  });

  it("closes when the question can't be shown", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { all } = steps({ save: false });
    all.askLose = () => Promise.reject(new Error("no dialog"));
    expect(await mayQuit(all)).toBe(true);
    vi.restoreAllMocks();
  });
});
