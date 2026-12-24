import { describe, expect, it } from "vitest";
import { cancellableWait, etaLabel, etaSeconds, isCancelled } from "./jobs";
import { en, pl } from "../i18n/sections/grid";

describe("etaSeconds", () => {
  it("extrapolates the average rate", () => {
    // A quarter done in 10 s: 30 s to go.
    expect(etaSeconds(0, 10_000, 25, 100)).toBeCloseTo(30);
  });

  it("waits for enough data", () => {
    expect(etaSeconds(0, 1000, 50, 100)).toBeUndefined();
    expect(etaSeconds(0, 10_000, 0, 100)).toBeUndefined();
    expect(etaSeconds(0, 10_000, 100, 100)).toBeUndefined();
  });
});

describe("etaLabel", () => {
  it("rounds like a person would", () => {
    const eta = en.job.eta;
    expect(etaLabel(undefined, eta)).toBe("");
    expect(etaLabel(4, eta)).toBe("a few seconds left");
    expect(etaLabel(44, eta)).toBe("about 40 s left");
    expect(etaLabel(150, eta)).toBe("about 3 min left");
    expect(etaLabel(3 * 3600 + 20 * 60, eta)).toBe("about 3 h 20 min left");
  });

  it("speaks Polish", () => {
    const eta = pl.job.eta;
    expect(etaLabel(undefined, eta)).toBe("");
    expect(etaLabel(4, eta)).toBe("zostało kilka sekund");
    expect(etaLabel(44, eta)).toBe("zostało ok. 40 s");
    expect(etaLabel(150, eta)).toBe("zostało ok. 3 min");
    expect(etaLabel(3 * 3600 + 20 * 60, eta)).toBe("zostało ok. 3 h 20 min");
  });
});

describe("isCancelled", () => {
  it("recognises the backend's cancel error", () => {
    expect(isCancelled("cancelled")).toBe(true);
    expect(isCancelled(new Error("JPG: cancelled"))).toBe(true);
    expect(isCancelled("disk full")).toBe(false);
  });
});

describe("cancellableWait", () => {
  it("passes the answer and the error on", async () => {
    const { wait } = cancellableWait();
    expect(await wait(Promise.resolve(1))).toBe(1);
    await expect(wait(Promise.reject("offline"))).rejects.toBe("offline");
  });

  it("ends a wait nobody answers, and drops a late answer", async () => {
    const { wait, cancel } = cancellableWait();
    let answer: (v: string) => void = () => {};
    const seen: unknown[] = [];
    const work = wait(new Promise<string>((r) => (answer = r)));
    const done = work.then(
      (v) => seen.push(v),
      (e) => seen.push(isCancelled(e)),
    );
    cancel();
    await done;
    answer("late");
    await new Promise((r) => setTimeout(r));
    expect(seen).toEqual([true]);
  });

  it("doesn't start another wait after a cancel", async () => {
    const { wait, cancel } = cancellableWait();
    cancel();
    cancel();
    const err = await wait(Promise.resolve("ready")).catch((e) => e);
    expect(isCancelled(err)).toBe(true);
  });
});
