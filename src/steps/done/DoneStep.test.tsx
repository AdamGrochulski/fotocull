// @vitest-environment jsdom
import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaCopyReport } from "../../lib/copy";
import type { ExportReport } from "../../lib/export";
import { clearExport } from "../../state/exportJob";
import { openReview, shownPhoto } from "../../test/app";
import { exportReport, type BackendOptions } from "../../test/backend";

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const step = (name: string) =>
  within(screen.getByRole("navigation", { name: "Steps" })).getByRole("button", { name: new RegExp(`^${name}`) });
// The names have fixed spaces in them.
const title = (name: string) => screen.findByRole("heading", { name: new RegExp(`^${name.replace(/ /g, "\\s")}$`) });
const rawSwitch = () => screen.getByRole("switch", { name: "Copy RAW too" });
const isOn = (el: HTMLElement) => (el as HTMLInputElement).checked || el.getAttribute("aria-checked") === "true";

// jsdom has no layout; without a size no row is drawn.
beforeEach(() => {
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
  vi.restoreAllMocks();
  clearExport();
});

/** Copies that end when told to, all well unless a hash is in `fail`. */
function copies() {
  const runs: { jobs: { hash: string; includeArw?: boolean }[]; end: (o?: { fail?: Record<string, string>; only?: number }) => void }[] = [];
  const copy_media = ({ photos, videos }: Record<string, unknown>) =>
    new Promise<MediaCopyReport>((resolve) => {
      const part = (jobs: { hash: string; baseName: string }[], fail: Record<string, string>, only = jobs.length) => {
        const ok = jobs.filter((j) => !fail[j.hash]).slice(0, only);
        const failed = jobs.flatMap((j) =>
          fail[j.hash] ? [{ hash: j.hash, name: j.baseName, error: fail[j.hash] }] : [],
        );
        return {
          copied: ok.length,
          filesCopied: ok.length,
          copiedHashes: ok.map((j) => j.hash),
          alreadyCopied: [],
          failed,
          errors: failed.map((f) => `${f.name}: ${f.error}`),
        };
      };
      runs.push({
        jobs: photos as { hash: string }[],
        end: ({ fail = {}, only } = {}) =>
          act(async () =>
            resolve({ photos: part(photos as never, fail, only), videos: part(videos as never, fail), cancelled: only !== undefined }),
          ),
      });
    });
  return { runs, commands: { copy_media } };
}
const hash = (n: number) => `hash-/card/DSC0000${n}.JPG`;

/** The first `keys` pressed in Choose, then Done. */
async function openDone(keys: string, options?: BackendOptions) {
  const app = await openReview(options);
  if (keys) await app.user.keyboard(keys);
  await app.user.click(step("Done"));
  return app;
}

describe("Enter after the last decision", () => {
  const titled = () => screen.getByRole("heading", { level: 2, name: /to copy$/ });

  it("doesn't copy, until another key is pressed", async () => {
    const copy = copies();
    const { user } = await openReview({ photos: 3, apart: 1, ...copy });
    await user.keyboard("{Enter}{Enter}{Enter}");
    expect(titled()).toBeTruthy();
    expect(copy.runs).toHaveLength(0);
    await user.keyboard("r{Enter}");
    await waitFor(() => expect(copy.runs).toHaveLength(1));
  });

  it("nor after compare, until the pointer is pressed", async () => {
    const copy = copies();
    const { user } = await openReview({ photos: 3, apart: 1, ...copy });
    await user.keyboard("c{Enter}aa{Enter}{Enter}");
    expect(titled()).toBeTruthy();
    expect(copy.runs).toHaveLength(0);
    await user.click(titled());
    await user.keyboard("{Enter}");
    await waitFor(() => expect(copy.runs).toHaveLength(1));
  });

  it("copies after a while without it, counted from when it is let go", async () => {
    const copy = copies();
    const { user } = await openReview({ photos: 3, apart: 1, ...copy });
    const wait = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)));
    await user.keyboard("{Enter>}");
    expect(titled()).toBeTruthy();
    await wait(800); // still held
    await user.keyboard("{/Enter}{Enter}");
    expect(copy.runs).toHaveLength(0);
    await wait(500);
    await user.keyboard("{Enter}");
    await wait(500);
    await user.keyboard("{Enter}");
    expect(copy.runs).toHaveLength(0);
    await wait(800);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(copy.runs).toHaveLength(1));
  });

  it("still presses a button reached with Tab", async () => {
    const copy = copies();
    const { user } = await openReview({ photos: 3, apart: 1, ...copy });
    await user.keyboard("{Enter}");
    const run = button(/^Copy 1/);
    for (let i = 0; i < 20 && document.activeElement !== run; i++) await user.tab();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(copy.runs).toHaveLength(1));
  });
});

describe("the copy", () => {
  it("nothing kept: says so, with a way back", async () => {
    const { backend, user } = await openDone("");
    expect(screen.getByText("Nothing kept yet")).toBeTruthy();
    expect(await title("Nothing to copy")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Copy/ })).toBeNull();
    await user.keyboard("{Enter}");
    expect(backend.count("copy_media")).toBe(0);
    await user.click(button("Back to choosing"));
    expect(shownPhoto()).toBe("DSC00001");
  });

  it("copies, says what was checked, and starts a new card", async () => {
    const copy = copies();
    const { backend, user } = await openDone("axa", copy);
    expect(screen.getByText("1 rejected")).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(await title("Copying 2 photos")).toBeTruthy();
    await copy.runs[0].end();
    expect(await title("2 photos copied")).toBeTruthy();
    expect(screen.getByText(/^2 files were read back .* You can take the card out\.$/)).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(copy.runs).toHaveLength(1);
    await user.click(button("Open folder"));
    expect(backend.count("open_dest_folder")).toBe(1);
    await user.click(button("New card"));
    expect(step("Card").getAttribute("aria-current")).toBe("step");
  });

  it("offers a new card when everything was rejected", async () => {
    const { user } = await openDone("xx");
    expect(screen.queryByRole("button", { name: "New card" })).toBeNull();
    await user.click(step("Choose"));
    await user.keyboard("x");
    expect(screen.queryByRole("button", { name: "Open folder" })).toBeNull();
    await user.click(button("New card"));
    expect(step("Card").getAttribute("aria-current")).toBe("step");
  });

  it("tries the failed ones again, and their errors go when they are copied", async () => {
    const copy = copies();
    const { user } = await openDone("aaa", copy);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(copy.runs).toHaveLength(1));
    await copy.runs[0].end({ fail: { [hash(2)]: "JPG: hash mismatch" } });
    expect(await title("1 not copied")).toBeTruthy();
    expect(screen.getByText("the copy didn't match, so it was removed")).toBeTruthy();
    await user.click(button("Try 1 again"));
    await waitFor(() => expect(copy.runs).toHaveLength(2));
    expect(copy.runs[1].jobs.map((j) => j.hash)).toEqual([hash(2)]);
    await copy.runs[1].end();
    expect(await title("3 photos copied")).toBeTruthy();
    expect(screen.queryByText(/error/)).toBeNull();
  });

  it("Try again by the list leaves what was kept since alone", async () => {
    const copy = copies();
    const { user } = await openDone("aa", copy);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(copy.runs).toHaveLength(1));
    await copy.runs[0].end({ fail: { [hash(1)]: "odd" } });
    await user.click(await screen.findByRole("button", { name: "Review them" }));
    await user.keyboard("a");
    expect(await title("2 more to copy")).toBeTruthy();
    await user.click(button("Try again"));
    await waitFor(() => expect(copy.runs).toHaveLength(2));
    expect(copy.runs[1].jobs.map((j) => j.hash)).toEqual([hash(1)]);
    expect(screen.getByText("1 kept since wait for the next copy.")).toBeTruthy();
    await copy.runs[1].end();
    expect(await title("1 more to copy")).toBeTruthy();
    expect(copy.runs).toHaveLength(2);
  });

  it("a copy stopped part way keeps the rest", async () => {
    const copy = copies();
    const { user } = await openDone("aaa", copy);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(copy.runs).toHaveLength(1));
    await user.click(button("Cancel"));
    await copy.runs[0].end({ only: 1 });
    expect(await title("2 more to copy")).toBeTruthy();
    expect(screen.getByText(/^Stopped\. 1\sphoto copied/)).toBeTruthy();
    expect(button(/^Copy 2\sphotos/)).toBeTruthy();
  });

  it("says when the destination is gone, and when it is back", async () => {
    let exists = true;
    const { user } = await openReview({
      commands: { check_dir: () => ({ exists, isDir: exists, readable: exists, writable: exists, overlaps: false }) },
    });
    await user.keyboard("a");
    exists = false;
    await user.click(step("Done"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/can't be found/);
    exists = true;
    act(() => void window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("says a full destination once, with the files under it", async () => {
    const copy = copies();
    const { user } = await openDone("aax", copy);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(copy.runs).toHaveLength(1));
    const full = "JPG: No space left on device (os error 28)";
    await copy.runs[0].end({ fail: { [hash(1)]: full, [hash(2)]: full } });
    expect((await screen.findByRole("alert")).textContent).toMatch(/is full/);
    expect(screen.getAllByText("no space left")).toHaveLength(2);
  });
});

describe("RAW for all", () => {
  it("keeps the RAW chosen by hand when it goes off, and can be undone", async () => {
    const copy = copies();
    const { user } = await openDone("raaa", copy);
    expect(screen.getByText("RAW is chosen for 1 of 3.")).toBeTruthy();
    expect(isOn(rawSwitch())).toBe(false);
    await user.click(rawSwitch());
    expect(isOn(rawSwitch())).toBe(true);
    expect(await title("3 photos and 3 RAW to copy")).toBeTruthy();
    await user.keyboard("r");
    expect(screen.getByText("RAW is chosen for 1 of 3.")).toBeTruthy();
    await user.keyboard("u");
    expect(isOn(rawSwitch())).toBe(true);
    // After the undo it still knows which one was chosen by hand.
    await user.keyboard("r");
    expect(screen.getByText("RAW is chosen for 1 of 3.")).toBeTruthy();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(copy.runs).toHaveLength(1));
    expect(copy.runs[0].jobs.map((j) => j.includeArw)).toEqual([true, false, false]);
  });
});

describe("the kept photos", () => {
  it("a click goes to the photo in Choose", async () => {
    const { user } = await openDone("axa");
    await user.click(await screen.findByRole("button", { name: "Go to DSC00003" }));
    expect(shownPhoto()).toBe("DSC00003");
  });

  it("Enter on one opens it and doesn't copy; the arrows move", async () => {
    const { backend, user } = await openDone("aaa");
    const first = await screen.findByRole("button", { name: "Go to DSC00001" });
    act(() => first.focus());
    await user.keyboard("{ArrowRight}");
    await waitFor(() => expect(document.activeElement).toBe(button("Go to DSC00002")));
    await user.keyboard("{Enter}");
    expect(shownPhoto()).toBe("DSC00002");
    expect(backend.count("copy_media")).toBe(0);
  });

  it("a clip goes to its tab", async () => {
    const { user } = await openReview({ videos: 1 });
    await user.click(button(/^Videos/));
    await user.keyboard("a");
    await user.click(step("Done"));
    expect(await title("1 video to copy")).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "Go to C0001" }));
    expect(shownPhoto()).toBe("C0001");
  });
});

describe("to send", () => {
  const event: BackendOptions["event"] = {
    event: { template: "party" },
    categories: { one: { kind: "custom", name: "Stage", order: 1 } },
    labels: { [hash(1)]: { one: true } },
  };

  it("one line without an event", async () => {
    const { user } = await openDone("a");
    await user.click(button("Set up"));
    expect(screen.getByRole("dialog", { name: "Event" })).toBeTruthy();
  });

  it("exports what was copied, then knows it is up to date", async () => {
    let done = false;
    let end = (_: ExportReport) => {};
    const copy = copies();
    const { backend, user } = await openDone("aaa", {
      event,
      commands: {
        ...copy.commands,
        archive_meta: () => (copy.runs.length ? [{ hash: hash(1), jpg: "jpg/DSC00001.JPG", present: true, meta: null }] : []),
        export_categories: ({ dryRun }) =>
          dryRun ? exportReport(done ? { kept: 2 } : { added: 2 }) : new Promise<ExportReport>((r) => (end = r)),
      },
    });
    expect(await screen.findByText("Copy the photos first.")).toBeTruthy();
    expect((button("Export") as HTMLButtonElement).disabled).toBe(true);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(copy.runs).toHaveLength(1));
    expect(screen.getByText("Available when the copy ends.")).toBeTruthy();
    await copy.runs[0].end();
    await waitFor(() => expect((button("Export") as HTMLButtonElement).disabled).toBe(false));
    await user.click(button("Export"));
    expect(await screen.findByRole("progressbar", { name: "Exporting" })).toBeTruthy();
    await user.click(step("Choose"));
    await user.click(screen.getByTitle("Go to the export"));
    done = true;
    await act(async () => end(exportReport({ added: 2 })));
    expect(await screen.findByText("1 photo exported in 2 sizes.")).toBeTruthy();
    const real = backend.calls.filter((c) => c.cmd === "export_categories" && !c.args.dryRun);
    expect(real).toHaveLength(1);
  });

  it("how an export went is not shown for another destination", async () => {
    const { backend, user } = await openDone("", {
      event,
      settings: { recentDests: ["/dest", "/other"] },
      commands: {
        archive_meta: ({ destDir }) =>
          destDir === "/dest" ? [{ hash: hash(1), jpg: "jpg/DSC00001.JPG", present: true, meta: null }] : [],
        export_categories: ({ dryRun }) => exportReport(dryRun ? { kept: 7 } : { added: 7 }),
      },
    });
    await waitFor(() => expect((button("Export") as HTMLButtonElement).disabled).toBe(false));
    await user.click(button("Export"));
    expect(await screen.findByText("1 photo exported in 2 sizes.")).toBeTruthy();
    await user.click(step("Card"));
    await user.click(button("Change"));
    await user.click(await screen.findByRole("button", { name: /^other/ }));
    await waitFor(() => expect(backend.count("scan_source")).toBe(2));
    await user.click(await screen.findByRole("button", { name: "Start choosing" }));
    await user.click(step("Done"));
    expect(await screen.findByText(/^No kept photo has a category/)).toBeTruthy();
    expect(screen.queryByText(/photo exported/)).toBeNull();
  });

  it("has every option of the export behind one button", async () => {
    const { user } = await openDone("a", { event });
    expect(screen.queryByRole("switch", { name: "Full size" })).toBeNull();
    await user.click(button("Options"));
    await user.click(screen.getByRole("switch", { name: "Full size" }));
    await user.click(screen.getByRole("switch", { name: "For the web" }));
    expect(screen.getByText("Pick at least one size.")).toBeTruthy();
    const names = screen.getByRole("textbox", { name: "File names" });
    await user.clear(names);
    await user.type(names, "party{Enter}");
    expect(screen.getByText(/^Without a number/)).toBeTruthy();
    // A part goes where the caret is, and the field keeps the focus.
    await user.click(names);
    await user.keyboard("_");
    await user.click(button("Number"));
    expect((names as HTMLInputElement).value).toBe("party_{nr}");
    expect(document.activeElement).toBe(names);
    await user.keyboard("{Enter}");
    expect(screen.queryByText(/^Without a number/)).toBeNull();
    await user.type(screen.getByRole("textbox", { name: "Stage" }), "2{Escape}");
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Stage" }).value).toBe("Stage");
    expect(button("Open export folder")).toBeTruthy();
    expect(button("Open retouched folder")).toBeTruthy();
  });
});
