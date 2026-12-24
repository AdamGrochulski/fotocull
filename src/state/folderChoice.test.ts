import { describe, expect, it, vi } from "vitest";
import type { DirStatus, FolderRole } from "../types/fs";
import { folderChoice, NO_FOLDERS, type Folders } from "./folderChoice";

const good: DirStatus = { exists: true, isDir: true, readable: true, writable: null, overlaps: false };
const both = { source: good, dest: { ...good, writable: true } };

/** A choice whose checks end when told to. */
function setup() {
  const checks: {
    folders: (string | null)[];
    end: (r?: Record<FolderRole, DirStatus | null>) => Promise<void>;
    fail: () => Promise<void>;
  }[] = [];
  const shown = { now: NO_FOLDERS as Folders };
  const settle = () => new Promise<void>((r) => setTimeout(r));
  const choice = folderChoice(
    (...folders) =>
      new Promise((resolve, reject) => {
        checks.push({
          folders,
          end: (r = both) => (resolve(r), settle()),
          fail: () => (reject(new Error("no answer")), settle()),
        });
      }),
    (f) => (shown.now = f),
  );
  return { choice, checks, shown };
}

/** Folders `/card` and `/a`, checked and good. */
async function picked() {
  const s = setup();
  void s.choice.restore({ source: "/card", dest: "/a" });
  await s.checks[0].end();
  return s;
}

describe("folderChoice", () => {
  it("shows a picked path at once and allows no scan until it is checked", async () => {
    const { choice, checks, shown } = await picked();
    expect(choice.ready()).toEqual({ source: "/card", dest: "/a" });
    void choice.choose("dest", "/b");
    expect(shown.now.dest).toEqual({ path: "/b", status: null });
    expect(shown.now.source).toEqual({ path: "/card", status: good });
    expect(shown.now.checking).toBe(true);
    expect(choice.ready()).toBeNull();
    expect(checks[1].folders).toEqual(["/card", "/b"]);
    await checks[1].end();
    expect(shown.now.checking).toBe(false);
    expect(choice.ready()).toEqual({ source: "/card", dest: "/b" });
  });

  it("drops what it knew about the destination when the source changes", async () => {
    const { choice, shown } = await picked();
    void choice.choose("source", "/card2");
    expect(shown.now.source.status).toBeNull();
    expect(shown.now.dest).toEqual({ path: "/a", status: null });
  });

  it("follows the last pick, in whatever order the checks end", async () => {
    const { choice, checks, shown } = await picked();
    void choice.choose("dest", "/b");
    void choice.choose("dest", "/c");
    await checks[2].end();
    await checks[1].end({ ...both, dest: { ...good, writable: false } });
    expect(choice.ready()).toEqual({ source: "/card", dest: "/c" });

    void choice.choose("source", "/x");
    void choice.choose("dest", "/d");
    await checks[3].end();
    expect(shown.now.checking).toBe(true);
    expect(choice.ready()).toBeNull();
    await checks[4].end();
    expect(checks[4].folders).toEqual(["/x", "/d"]);
    expect(choice.ready()).toEqual({ source: "/x", dest: "/d" });
  });

  it("puts a folder picked during startup before the remembered one", async () => {
    const { choice, checks, shown } = setup();
    void choice.choose("source", "/new");
    void choice.restore({ source: "/old", dest: "/a" });
    expect(shown.now.source.path).toBe("/new");
    await checks[0].end({ source: good, dest: null });
    expect(choice.ready()).toBeNull();
    await checks[1].end();
    expect(choice.ready()).toEqual({ source: "/new", dest: "/a" });
  });

  it("refuses folders whose check failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { choice, checks, shown } = setup();
    void choice.choose("dest", "/a");
    await checks[0].fail();
    expect(shown.now.checking).toBe(false);
    expect(shown.now.source.status).toBeNull();
    expect(shown.now.dest.status?.writable).toBe(false);
    expect(choice.ready()).toBeNull();
    vi.restoreAllMocks();
  });
});
