import { describe, expect, it } from "vitest";
import { exportReport } from "../../test/backend";
import { exportBlocked, exportStatus, outdated, withKept } from "./exportState";

describe("the state of the export", () => {
  it("tells never, up to date and changed apart", () => {
    expect(exportStatus(exportReport({ added: 5 }))).toBe("never");
    expect(exportStatus(exportReport({ kept: 5 }))).toBe("upToDate");
    expect(exportStatus(exportReport({ kept: 5, added: 1 }))).toBe("changed");
    expect(exportStatus(exportReport({ removed: 5 }))).toBe("changed");
  });

  it("a result stands until something changes; a partial one stays", () => {
    const more = exportReport({ added: 2 });
    expect(outdated(exportReport({ added: 3 }), exportReport({ kept: 3 }))).toBe(false);
    expect(outdated(exportReport({ added: 3 }), more)).toBe(true);
    expect(outdated(exportReport({ cancelled: true }), more)).toBe(false);
    expect(outdated(exportReport({ errors: ["x"] }), more)).toBe(false);
  });

  it("says why it can't run", () => {
    const ok = { read: true, variants: true, copying: false, ready: 1, waiting: 0, leftovers: 0 };
    expect(exportBlocked(ok)).toBeNull();
    expect(exportBlocked({ ...ok, copying: true, read: false })).toBe("whenCopied");
    expect(exportBlocked({ ...ok, read: false })).toBe("reading");
    expect(exportBlocked({ ...ok, variants: false })).toBe("noVariant");
    expect(exportBlocked({ ...ok, ready: 0, waiting: 2 })).toBe("copyFirst");
    expect(exportBlocked({ ...ok, ready: 0 })).toBe("noCopied");
    // Labels taken away: the files have to go too.
    expect(exportBlocked({ ...ok, ready: 0, leftovers: 3 })).toBeNull();
  });

  it("adds kept photos the archive doesn't have", () => {
    const photo = (h: string) => ({ baseName: h, hash: h, jpgPath: `/card/${h}.JPG`, sourceDir: "/card" });
    const accept = { kind: "accept" as const, newName: "", includeArw: false };
    const archive = [{ hash: "a", jpg: "jpg/a.JPG", present: true, meta: null }];
    const all = withKept(
      archive,
      [photo("a"), photo("b"), photo("c"), photo("d")],
      [accept, { ...accept, newName: "Ada" }, { ...accept, kind: "reject" as const }],
    );
    expect(all.map((p) => p.jpg)).toEqual(["jpg/a.JPG", "jpg/Ada.JPG"]);
    expect(archive).toHaveLength(1);
  });
});
