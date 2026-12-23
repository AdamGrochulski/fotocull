// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaCopyReport } from "../lib/copy";
import type { Binding } from "../lib/keys";
import { saveNow, saveWith } from "../state/saveNow";
import { openApp, openReview, shownPhoto } from "../test/app";
import { RootBoundary } from "./ErrorBoundary";
import { menuItems } from "./keymap";
import { canOpen, stepOf } from "./steps";

const step = (name: string) =>
  within(screen.getByRole("navigation", { name: "Steps" })).getByRole<HTMLButtonElement>("button", {
    name: new RegExp(`^${name}`),
  });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const current = () => document.querySelector("[aria-current=step]")?.textContent;

/** A copy that ends when told, as if every photo sent was copied. */
function heldCopy() {
  let end = () => {};
  const copy_media = ({ photos }: Record<string, unknown>) =>
    new Promise<MediaCopyReport>((resolve) => {
      const none = { filesCopied: 0, errors: [], alreadyCopied: [], failed: [], copied: 0, copiedHashes: [] };
      const hashes = (photos as { hash: string }[]).map((p) => p.hash);
      end = () =>
        resolve({
          photos: { ...none, copied: hashes.length, filesCopied: hashes.length, copiedHashes: hashes },
          videos: none,
          cancelled: false,
        });
    });
  return { commands: { copy_media }, end: () => end() };
}

describe("steps", () => {
  it("map every phase, and need a scan with something in it", () => {
    expect((["setup", "scanning", "scanned", "review", "summary"] as const).map(stepOf)).toEqual([
      "card", "card", "card", "choose", "done",
    ]);
    expect(canOpen("card", "setup", 0)).toBe(true);
    expect(canOpen("choose", "setup", 5)).toBe(false);
    expect(canOpen("done", "scanning", 5)).toBe(false);
    expect(canOpen("done", "scanned", 0)).toBe(false);
    expect(canOpen("done", "scanned", 1)).toBe(true);
  });

  it("open once the card is scanned, and count", async () => {
    const { user } = await openApp();
    expect(current()).toBe("Card");
    expect(step("Choose").disabled).toBe(true);
    expect(step("Done").disabled).toBe(true);
    await user.click(await screen.findByRole("button", { name: /^Scan/ }));
    await screen.findByRole("button", { name: /^Start review/ });
    await user.click(step("Choose"));
    expect(current()).toBe("Choose3 left");
    await user.keyboard("a");
    expect(step("Choose").textContent).toBe("Choose2 left");
    expect(step("Done").textContent).toBe("Done1");
  });

  it("Done opens with photos undecided, and Choose where it was left", async () => {
    const { user } = await openReview();
    await user.keyboard("a{ArrowRight}");
    expect(shownPhoto()).toBe("DSC00003");
    await user.click(step("Done"));
    expect(current()).toBe("Done1");
    expect(button(/^Copy 1/)).toBeTruthy();
    expect(screen.queryByText("Review complete")).toBeNull();
    await user.click(step("Choose"));
    expect(shownPhoto()).toBe("DSC00003");
    await user.click(step("Card"));
    await user.click(step("Choose"));
    expect(shownPhoto()).toBe("DSC00003");
  });

  it("Done straight after the scan knows the decisions saved before", async () => {
    const { user } = await openApp({
      commands: {
        session_open: () => ({
          photos: { "hash-/card/DSC00002.JPG": { kind: "accept", includeArw: false, newName: "" } },
          videos: {},
          names: [],
          otherComputers: 0,
        }),
      },
    });
    await user.click(await screen.findByRole("button", { name: /^Scan/ }));
    await screen.findByRole("button", { name: /^Start review/ });
    await user.click(step("Done"));
    expect(current()).toBe("Done1");
    await user.click(step("Choose"));
    expect(shownPhoto()).toBe("DSC00001");
  });

  it("undo in Done goes back to the photo", async () => {
    const { user } = await openReview();
    await user.keyboard("axa");
    expect(current()).toBe("Done2");
    await user.keyboard("u");
    expect(current()).toBe("Choose1 left");
    expect(shownPhoto()).toBe("DSC00003");
  });

  it("a scan with everything decided starts in Done", async () => {
    const { user } = await openReview({ photos: 1 });
    await user.keyboard("a");
    await user.click(step("Card"));
    await user.click(button(/^Start review/));
    expect(current()).toBe("Done1");
  });
});

describe("the copy and the steps", () => {
  it("Choose stays open during a copy, which doesn't pull the user back", async () => {
    const copy = heldCopy();
    const { backend, user } = await openReview({ commands: copy.commands });
    await user.keyboard("a");
    await user.click(step("Done"));
    await user.click(button(/^Copy 1/));
    await waitFor(() => expect(backend.count("copy_media")).toBe(1));
    expect(screen.queryByTitle("Go to the copy")).toBeNull();
    await user.click(step("Choose"));
    expect(shownPhoto()).toBe("DSC00002");
    expect(screen.getByTitle("Go to the copy")).toBeTruthy();
    await user.keyboard("a");
    copy.end();
    await waitFor(() => expect(screen.queryByTitle("Go to the copy")).toBeNull());
    expect(shownPhoto()).toBe("DSC00003");
    // Decided after leaving Done: waits there for the user.
    expect(backend.count("copy_media")).toBe(1);
    await user.click(step("Done"));
    expect(button(/^Copy 1/)).toBeTruthy();
  });

  it("Done sums up when the copy ends there, and more can be copied after", async () => {
    const copy = heldCopy();
    const { backend, user } = await openReview({ commands: copy.commands });
    await user.keyboard("a");
    await user.click(step("Done"));
    await user.click(button(/^Copy 1/));
    await waitFor(() => expect(backend.count("copy_media")).toBe(1));
    copy.end();
    expect(await screen.findByText(/^Copied 1 photo/)).toBeTruthy();
    await user.click(step("Choose"));
    await user.keyboard("a");
    await user.click(step("Done"));
    expect(button(/^Copy 1/)).toBeTruthy();
  });

  it("shows how far it is", async () => {
    const copy = heldCopy();
    const { user } = await openReview({ commands: copy.commands });
    await user.keyboard("ga");
    await user.click(button("More"));
    await user.click(screen.getByRole("menuitem", { name: /^Copy 1/ }));
    expect(screen.getByRole("progressbar", { name: "Copying" }).getAttribute("aria-valuenow")).toBe("0");
    await user.click(await screen.findByTitle("Go to the copy"));
    expect(current()).toBe("Done1");
  });
});

describe("the menu and the list of shortcuts", () => {
  const press = { keep: vi.fn() };
  const maps: { title: string; bindings: Binding[] }[] = [
    { title: "Empty", bindings: [{ keys: ["Z"], run: () => {} }] },
    { title: "One", bindings: [
      { keys: ["A", "Space"], run: press.keep, hint: { label: "Keep" }, menu: {} },
      { keys: ["H"], run: () => {}, hint: { label: "Histogram" }, menu: { checked: true } },
      { keys: ["N"], run: () => {}, hint: { label: "Rename" } },
    ] },
    { title: "Two", bindings: [{ keys: [], run: () => {}, hint: { label: "Report" }, menu: { disabled: true } }] },
  ];

  it("menu entries come from the bindings", () => {
    const items = menuItems(maps);
    expect(items.map((i) => [i.label, i.keys, i.checked, i.disabled, i.separated])).toEqual([
      ["Keep", "A", undefined, undefined, false],
      ["Histogram", "H", true, undefined, false],
      ["Report", undefined, undefined, true, true],
    ]);
    items[0].onSelect();
    expect(press.keep.mock.calls[0][0].key).toBe("A");
  });

  it("the menu runs what the view behind binds", async () => {
    const { user } = await openReview();
    await user.click(button("More"));
    await user.click(screen.getByRole("menuitemcheckbox", { name: /^Lock zoom/ }));
    await user.click(button("More"));
    expect(screen.getByRole("menuitemcheckbox", { name: /^Lock zoom/ }).getAttribute("aria-checked")).toBe("true");
    await user.keyboard("{Escape}a");
    expect(shownPhoto()).toBe("DSC00002");
  });

  it("? lists the keys of the view on the screen", async () => {
    const { user } = await openReview();
    await user.keyboard("?");
    const headings = () => within(screen.getByRole("dialog")).getAllByRole("heading").map((h) => h.textContent);
    expect(headings()).toEqual(["All shortcuts", "Choosing", "Everywhere"]);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.keyboard("g?");
    expect(headings()).toEqual(["All shortcuts", "Grid", "Everywhere"]);
  });

  it("the menu works before a card is chosen", async () => {
    const { user } = await openApp();
    await user.click(button("More"));
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["SettingsCtrl+,", "All shortcuts?"]);
    await user.keyboard("{Enter}");
    expect(screen.getByRole("dialog", { name: "Settings" })).toBeTruthy();
  });
});

describe("key styles", () => {
  it("by default up and down decide, left and right only move", async () => {
    const { user } = await openReview();
    await user.keyboard("{ArrowRight}");
    expect(shownPhoto()).toBe("DSC00002");
    expect(step("Choose").textContent).toBe("Choose3 left");
    await user.keyboard("{ArrowUp}{ArrowDown}");
    expect(step("Choose").textContent).toBe("Choose1 left");
    expect(step("Done").textContent).toBe("Done1");
  });

  it("moving on from the last photo stays there", async () => {
    const { user } = await openReview({ photos: 1 });
    await user.keyboard("{ArrowRight}{ArrowRight}{ArrowLeft}");
    expect(shownPhoto()).toBe("DSC00001");
  });

  it("the setting brings the old way back", async () => {
    const { user } = await openReview();
    await user.keyboard("{Control>},{/Control}");
    await user.click(button("Left and right decide"));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.keyboard("{ArrowRight}{ArrowLeft}");
    expect(step("Done").textContent).toBe("Done1");
    expect(step("Choose").textContent).toBe("Choose1 left");
  });
});

describe("the settings", () => {
  it("a number can be typed digit by digit and stays in range", async () => {
    const { user } = await openApp({ settings: { detectFaces: true } });
    await user.keyboard("{Control>},{/Control}");
    const field = screen.getByLabelText<HTMLInputElement>("Suggest Group from");
    await user.clear(field);
    await user.type(field, "12");
    expect(field.value).toBe("12");
    await user.type(field, "0");
    await user.tab();
    expect(field.value).toBe("12");
  });
});

describe("an error while drawing", () => {
  let broken = false;
  // The grid reads the clocks to build its blocks: that is where it throws.
  const clocks = new Proxy(
    {},
    {
      get() {
        if (broken) throw new Error("test");
        return undefined;
      },
    },
  );
  const event_open = () => ({ event: {}, categories: {}, labels: {}, clocks, adjust: {}, photoAdjust: {} });
  beforeEach(() => {
    broken = false;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => void vi.restoreAllMocks());

  it("saves decisions and tries again", async () => {
    // Seven photos: a save left over from another test never has the sixth.
    const session_put = vi.fn((_: Record<string, unknown>) => null);
    const { user } = await openReview({ photos: 7, commands: { event_open, session_put } });
    await user.keyboard("]]]]]a");
    broken = true;
    await user.keyboard("g");
    expect(screen.getByRole("alert").textContent).toContain("Something went wrong here");
    await waitFor(() => expect(JSON.stringify(session_put.mock.calls)).toContain("DSC00006"));
    broken = false;
    await user.click(button("Try again"));
    expect(document.querySelector(".grid-view")).toBeTruthy();
  });

  it("leads back to the card, with the steps still there", async () => {
    const { user } = await openReview({ commands: { event_open } });
    broken = true;
    await user.keyboard("g");
    await user.click(button("Back to the card"));
    expect(current()).toBe("Card");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("outside the steps, starts again only with the decisions saved", async () => {
    let ok = false;
    const save = vi.fn(() => Promise.resolve(ok));
    saveWith(save);
    const Bad = () => {
      throw new Error("test");
    };
    render(<RootBoundary><Bad /></RootBoundary>);
    expect(await screen.findByText(/^Can.t save review progress/)).toBeTruthy();
    expect(save).toHaveBeenCalledTimes(1);
    ok = true;
    fireEvent.click(button("Start again"));
    expect(await screen.findByText("Your decisions are saved.")).toBeTruthy();
    expect(save).toHaveBeenCalledTimes(2);
  });
});

describe("saveNow", () => {
  it("tells of a failed and of a stuck save", async () => {
    saveWith(() => Promise.reject(new Error("offline")));
    expect(await saveNow()).toBe(false);
    saveWith(() => new Promise(() => {}));
    expect(await saveNow(5)).toBe(false);
    saveWith(() => Promise.resolve(true));
    expect(await saveNow()).toBe(true);
  });
});
