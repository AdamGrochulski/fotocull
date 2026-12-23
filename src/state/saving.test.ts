import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import type { StoredDecision } from "../lib/session";
import { progressSaver, withUnsaved, type Progress } from "./saving";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const keep: StoredDecision = { kind: "accept", includeArw: false, newName: "" };
const drop: StoredDecision = { ...keep, kind: "reject" };
const none: Progress = { photos: {}, videos: {}, names: [], labels: {} };

/** A saver whose writes end when told to. */
function setup() {
  const writes: { cmd: string; args: any; end: () => Promise<void>; fail: () => Promise<void> }[] = [];
  const settle = () => new Promise<void>((r) => setTimeout(r));
  vi.mocked(invoke).mockImplementation(
    (cmd, args) =>
      new Promise<any>((resolve, reject) => {
        writes.push({
          cmd,
          args,
          end: () => (resolve(null), settle()),
          fail: () => (reject("offline"), settle()),
        });
      }),
  );
  const state = { now: none, error: null as string | null };
  const saver = progressSaver(
    () => state.now,
    (e) => (state.error = e),
  );
  return { saver, state, writes, settle };
}

describe("progressSaver", () => {
  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
  afterEach(() => void vi.restoreAllMocks());

  it("has nothing to save without a review", async () => {
    const { saver, state, writes } = setup();
    state.now = { ...none, photos: { a: keep } };
    expect(saver.hasUnsaved()).toBe(false);
    expect(await saver.save()).toBe(true);
    expect(writes).toEqual([]);
  });

  it("saves what changed, once", async () => {
    const { saver, state, writes, settle } = setup();
    saver.open("/a", none);
    state.now = { ...none, photos: { x: keep }, names: ["Ania"], labels: { x: { group: true } } };
    const saved = saver.save();
    await settle();
    expect(writes[0].args).toEqual({ destDir: "/a", delta: { photos: { x: keep }, videos: {}, names: ["Ania"] } });
    await writes[0].end();
    expect(writes[1].cmd).toBe("event_put");
    expect(writes[1].args.delta.labels).toEqual({ x: { group: true } });
    await writes[1].end();
    expect(await saved).toBe(true);
    expect(saver.hasUnsaved()).toBe(false);
    expect(await saver.save()).toBe(true);
    expect(writes).toHaveLength(2);
  });

  it("knows of a decision made while a save runs", async () => {
    const { saver, state, writes, settle } = setup();
    saver.open("/a", none);
    state.now = { ...none, photos: { x: keep } };
    const saved = saver.save();
    await settle();
    state.now = { ...none, photos: { x: keep, y: drop } };
    await writes[0].end();
    expect(await saved).toBe(true);
    expect(saver.hasUnsaved()).toBe(true);
    expect(saver.unsaved().session.photos).toEqual({ y: drop });
  });

  it("keeps what a failed save didn't deliver, newer changes on top", async () => {
    const { saver, state, writes, settle } = setup();
    saver.open("/a", none);
    saver.changeEvent({ event: { date: "2026-10-15", exportWeb: false } });
    const saved = saver.save();
    await settle();
    // While it is on the way it still counts as unsaved.
    expect(saver.unsaved().event.event).toEqual({ date: "2026-10-15", exportWeb: false });
    saver.changeEvent({ event: { date: "2026-10-16" } });
    await writes[0].fail();
    expect(await saved).toBe(false);
    expect(state.error).toBe("offline");
    expect(saver.unsaved().event.event).toEqual({ date: "2026-10-16", exportWeb: false });
  });

  it("keeps a stuck save of the last review apart from the next one", async () => {
    const { saver, state, writes, settle } = setup();
    saver.open("/a", none);
    state.now = { ...none, photos: { x: keep }, labels: { x: { group: true } } };
    const stuck = saver.save();
    const queued = saver.save();
    await settle();

    saver.open("/b", { ...none, photos: { z: drop } });
    state.now = { ...none, photos: { z: drop, y: keep } };
    saver.changeEvent({ event: { date: "2026-10-15" } });
    const next = saver.save();
    await settle();
    // It doesn't wait for the stuck one.
    expect(writes[1].args).toEqual({ destDir: "/b", delta: { photos: { y: keep }, videos: {}, names: [] } });

    // The late one ends with its own values in its own folder.
    await writes[0].end();
    expect(writes[2].args.destDir).toBe("/a");
    expect(writes[2].args.delta.labels).toEqual({ x: { group: true } });
    expect(writes[2].args.delta.event).toBeUndefined();
    await writes[2].fail();
    expect(await stuck).toBe(false);
    expect(await queued).toBe(false);
    expect(state.error).toBeNull();

    await writes[1].end();
    expect(writes[3].args.destDir).toBe("/b");
    expect(writes[3].args.delta.event).toEqual({ date: "2026-10-15" });
    await writes[3].end();
    expect(await next).toBe(true);
    expect(saver.hasUnsaved()).toBe(false);
    expect(writes).toHaveLength(4);
  });

  it("takes the error back when the change that failed is undone", async () => {
    const { saver, state, writes, settle } = setup();
    saver.open("/a", none);
    state.now = { ...none, photos: { x: drop } };
    const saved = saver.save();
    await settle();
    await writes[0].fail();
    expect(await saved).toBe(false);
    expect(state.error).toBe("offline");
    state.now = none;
    expect(await saver.save()).toBe(true);
    expect(state.error).toBeNull();
    expect(writes).toHaveLength(1);
  });
});

/** A destination on disk: saves reach it when they end, reads see what is there. */
describe("reading the destination again", () => {
  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
  afterEach(() => void vi.restoreAllMocks());

  function rescan() {
    const s = setup();
    const disk: Progress = { ...none, photos: {} };
    const land = async (i: number) => {
      for (const [hash, d] of Object.entries(s.writes[i].args.delta.photos as Record<string, StoredDecision | null>)) {
        if (d) disk.photos[hash] = d;
        else delete disk.photos[hash];
      }
      await s.writes[i].end();
    };
    let answer = () => {};
    const read = vi.fn(async () => {
      const photos = { ...disk.photos };
      await new Promise<void>((r) => (answer = r));
      return { ...none, photos };
    });
    /** Open the next review as the app does: what was read, the rest on top. */
    const reopen = (record: Progress) => {
      const unsaved = s.saver.unsaved();
      s.state.now = withUnsaved(record, unsaved);
      s.saver.open("/a", record, unsaved.event);
    };
    s.saver.open("/a", none);
    return { ...s, disk, land, read, reopen, answer: async () => (answer(), s.settle()) };
  }

  it("lets the save on its way end first and holds back the queued one", async () => {
    const { saver, state, writes, settle, disk, land, read, reopen, answer } = rescan();
    state.now = { ...none, photos: { x: keep } };
    const first = saver.save();
    await settle();
    state.now = { ...none, photos: { x: keep, y: drop } };
    const queued = saver.save();
    const again = saver.reread(read);
    await settle();
    expect(read).not.toHaveBeenCalled();

    await land(0);
    expect(await first).toBe(true);
    expect(await queued).toBe(false);
    expect(read).toHaveBeenCalledTimes(1);
    // One asked for while reading waits too.
    expect(await saver.save()).toBe(false);
    expect(writes).toHaveLength(1);
    expect(saver.unsaved().session.photos).toEqual({ y: drop });

    await answer();
    reopen(await again);
    expect(state.now.photos).toEqual({ x: keep, y: drop });
    void saver.save();
    await settle();
    await land(1);
    expect(disk.photos).toEqual({ x: keep, y: drop });
    expect(saver.hasUnsaved()).toBe(false);
  });

  it.each([
    ["arrives", true],
    ["fails", false],
  ])("doesn't bring back a decision undone while its save %s", async (_, arrives) => {
    const { saver, state, writes, settle, disk, land, read, reopen, answer } = rescan();
    state.now = { ...none, photos: { x: drop } };
    void saver.save();
    await settle();
    state.now = none;
    const again = saver.reread(read);
    await (arrives ? land(0) : writes[0].fail());
    await answer();
    reopen(await again);
    expect(state.now.photos).toEqual({});
    expect(saver.hasUnsaved()).toBe(arrives);
    if (arrives) {
      void saver.save();
      await settle();
      await land(1);
    }
    expect(disk.photos).toEqual({});
  });

  it("saves again after a scan that was given up", async () => {
    const { saver, state, writes, settle, read } = rescan();
    state.now = { ...none, photos: { x: keep } };
    void saver.reread(read);
    expect(await saver.save()).toBe(false);
    expect(saver.hasUnsaved()).toBe(true);
    expect(state.error).toBeNull();
    saver.resume();
    const saved = saver.save();
    await settle();
    await writes[0].end();
    expect(await saved).toBe(true);
  });
});

describe("withUnsaved", () => {
  it("puts changes the destination didn't get over what it holds", () => {
    const { saver, state } = setup();
    saver.open("/a", { ...none, photos: { x: keep, y: keep }, labels: { x: { group: true } } });
    state.now = { ...none, photos: { x: drop, z: keep }, names: ["Ania"], labels: { z: { group: false } } };
    // Another computer decided about `w` meanwhile.
    const read = { ...none, photos: { x: keep, y: keep, w: drop }, names: ["Ola"], labels: { x: { group: true } } };
    expect(withUnsaved(read, saver.unsaved())).toEqual({
      photos: { x: drop, z: keep, w: drop },
      videos: {},
      names: ["Ola", "Ania"],
      labels: { z: { group: false } },
    });
  });
});
