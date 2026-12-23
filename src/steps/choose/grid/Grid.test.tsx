// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { openReview, shownPhoto } from "../../../test/app";
import type { BackendOptions } from "../../../test/backend";
import { matching } from "./NameField";

const name = (n: number) => `DSC${String(n).padStart(5, "0")}`;
const button = (n: string | RegExp) => screen.getByRole("button", { name: n });
const maybe = (n: string | RegExp) => screen.queryByRole("button", { name: n });
const tiles = () => [...document.querySelectorAll<HTMLElement>(".grid-tile")];
const tile = (n: number) => document.querySelector<HTMLElement>(`.grid-tile[title*="${name(n)}"] .grid-tile__photo`)!;
const numbersOf = (sel: string) => [...document.querySelectorAll(sel)].map((e) => Number(/DSC(\d+)/.exec(e.getAttribute("title")!)![1]));
const current = () => numbersOf(".grid-tile.is-current");
const selected = () => numbersOf(".grid-tile.is-selected");
const bar = () => document.querySelector<HTMLElement>(".shell__bar")!;
const about = (n: number) => tile(n).getAttribute("aria-label")!;
const decided = () => ["Undecided", "Kept", "Rejected"].map((f) => Number(/\d+$/.exec(button(new RegExp(`^${f}`)).textContent!)![0]));

/** Seconds between shots: 30, except where given. */
const shotAt = (seconds: number[]): BackendOptions["commands"] => ({
  index_media: ({ paths, kind }) =>
    (paths as string[]).map((path, i) => ({
      path,
      hash: `hash-${path}`,
      copied: null,
      meta: kind === "photo" ? { capturedAt: new Date(Date.UTC(2026, 0, 1, 8) + seconds[i] * 1000).toISOString().slice(0, 19) } : null,
      error: null,
    })),
});
/** Photo 1, a burst of 2 to 4, photo 5. */
const burst = { photos: 5, commands: shotAt([0, 60, 61, 62, 120]) };

async function openGrid(options?: BackendOptions) {
  const app = await openReview(options);
  await app.user.keyboard("g");
  return app;
}

describe("the current photo", () => {
  it("is moved by the arrows, which decide nothing", async () => {
    const { user } = await openGrid({ photos: 12 });
    expect(current()).toEqual([1]);
    await user.keyboard("{ArrowRight}{ArrowRight}{ArrowLeft}");
    expect(current()).toEqual([2]);
    await user.keyboard("{ArrowDown}");
    expect(current()[0]).toBeGreaterThan(5);
    await user.keyboard("{ArrowUp}");
    expect(current()).toEqual([2]);
    await user.keyboard("{End}");
    expect(current()).toEqual([12]);
    expect(decided()).toEqual([12, 0, 0]);
  });

  it.each([["a", 1], [" ", 1], ["x", 2], ["{Delete}", 2]])("%s decides", async (key, column) => {
    const { user } = await openGrid();
    await user.keyboard(key);
    expect(decided()[column]).toBe(1);
    expect(current()).toEqual([1]); // stays
  });

  it("is decided by the buttons, which show their keys", async () => {
    const { user } = await openGrid();
    expect(button("Keep").querySelector("kbd")?.textContent).toBe("A");
    expect(button("Reject").querySelector("kbd")?.textContent).toBe("X");
    await user.click(button("Reject"));
    expect(about(1)).toContain("rejected");
    expect(button("Reject").getAttribute("aria-pressed")).toBe("true");
    await user.click(button("Keep"));
    expect(about(1)).toContain("kept");
    expect(document.querySelectorAll(".grid-tile__line .is-keep")).toHaveLength(1);
  });

  it.each(["{Enter}", "g", "{Escape}"])("%s opens it, and it is still the current one after", async (key) => {
    const { user } = await openGrid();
    await user.keyboard(`{ArrowRight}${key}`);
    expect(shownPhoto()).toBe(name(2));
    await user.keyboard("]g");
    expect(current()).toEqual([3]);
  });

  it("opens with a double click", async () => {
    const { user } = await openGrid();
    await user.dblClick(tile(3));
    expect(shownPhoto()).toBe(name(3));
  });

  it("stays when another step is opened meanwhile", async () => {
    const { user } = await openGrid();
    await user.keyboard("{ArrowRight}");
    await user.click(button(/^Card/));
    await user.click(button(/^Choose/));
    expect(current()).toEqual([2]);
  });
});

describe("the selection", () => {
  it("grows with Shift and the arrows, and a plain arrow ends it", async () => {
    const { user } = await openGrid({ photos: 5 });
    expect(selected()).toEqual([]);
    await user.keyboard("{ArrowRight}{Shift>}{ArrowRight}{ArrowRight}{/Shift}");
    expect(selected()).toEqual([2, 3, 4]);
    expect(bar().textContent).toContain("3 selected");
    await user.keyboard("{Shift>}{ArrowLeft}{/Shift}");
    expect(selected()).toEqual([2, 3]);
    await user.keyboard("{ArrowRight}");
    expect(selected()).toEqual([]);
    expect(current()).toEqual([4]);
  });

  it("takes clicks with Ctrl and Shift as a file manager does", async () => {
    const { user } = await openGrid({ photos: 6 });
    await user.click(tile(2));
    await user.keyboard("{Control>}");
    await user.click(tile(5));
    expect(selected()).toEqual([2, 5]);
    await user.click(tile(2));
    expect(selected()).toEqual([5]);
    await user.keyboard("{/Control}");
    await user.click(tile(3));
    await user.keyboard("{Shift>}");
    await user.click(tile(6));
    await user.keyboard("{/Shift}");
    expect(selected()).toEqual([3, 4, 5, 6]);
    await user.click(tile(1));
    expect(selected()).toEqual([]);
  });

  it("is decided at once and undone at once", async () => {
    const { user } = await openGrid({ photos: 4 });
    await user.keyboard("{Control>}a{/Control}x");
    expect(decided()).toEqual([0, 0, 4]);
    await user.keyboard("{Escape}{End}u");
    expect(decided()).toEqual([4, 0, 0]);
    expect(selected()).toEqual([1, 2, 3, 4]);
  });

  it("Escape closes the name, then the selection, then the grid", async () => {
    const { user } = await openGrid();
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}n");
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Name for 2 photos" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("combobox", { name: /^Name/ })).toBeNull();
    expect(selected()).toEqual([1, 2]);
    await user.keyboard("{Escape}");
    expect(selected()).toEqual([]);
    expect(shownPhoto()).toBeUndefined();
    await user.keyboard("{Escape}");
    expect(shownPhoto()).toBe(name(2));
  });

  it("doesn't come back after a filter hid it", async () => {
    const { user } = await openGrid({ photos: 4 });
    await user.click(button(/^Undecided/));
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}a");
    expect(tiles()).toHaveLength(2);
    await user.click(button(/^All/));
    expect(selected()).toEqual([]);
  });

  it("is compared when it has two to four photos", async () => {
    const { user } = await openGrid({ photos: 6 });
    expect(maybe("Compare")).toBeNull();
    await user.keyboard("{Control>}a{/Control}");
    expect((button("Compare") as HTMLButtonElement).disabled).toBe(true);
    expect(button("Compare").title).toBe("Compare works with up to 4 photos");
    await user.keyboard("c"); // the key agrees with the button
    expect(document.querySelectorAll(".compared")).toHaveLength(0);
    await user.keyboard("{Escape}{Home}{Shift>}{ArrowRight}{/Shift}");
    await user.click(button("Compare"));
    expect(document.querySelectorAll(".compared")).toHaveLength(2);
    await user.keyboard("{Escape}");
    expect(current()).toEqual([2]);
  });

  it("gets RAW, a name and a category", async () => {
    const { user } = await openGrid({ photos: 4 });
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}");
    await user.click(screen.getByRole("switch", { name: "RAW" }));
    expect(screen.getByRole("switch", { name: "RAW" }).getAttribute("aria-checked")).toBe("true");
    await user.click(button("Name"));
    await user.keyboard("Ania");
    expect(bar().textContent).toContain("Ania, Ania_1");
    await user.keyboard("{Enter}a");
    expect(about(1)).toContain("Ania (DSC00001), kept, with RAW");
    await user.click(button("Category"));
    await user.keyboard("Stage{Enter}{Escape}");
    await waitFor(() => expect(about(2)).toContain("Stage"));
    expect(about(3)).not.toContain("Stage");
  });
});

describe("the bar", () => {
  it("shows the RAW and name chosen in the single view", async () => {
    const { user } = await openReview();
    await user.keyboard("rn");
    await user.keyboard("Ania{Enter}g");
    expect(screen.getByRole("switch", { name: "RAW" }).getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector(".grid-bar__name")?.textContent).toBe("Ania");
    expect(about(1)).toContain("Ania (DSC00001)");
    await user.keyboard("a0");
    // Without a decision again, but with both still there.
    expect(decided()).toEqual([3, 0, 0]);
    expect(about(1)).toContain("Ania (DSC00001), with RAW");
  });

  it("the category list stays with its photos when a filter hides them", async () => {
    const { user, backend } = await openGrid();
    await user.selectOptions(screen.getByRole("combobox", { name: /categor/i }), "none");
    await user.keyboard("k");
    await user.keyboard("Partners{Enter}");
    expect(current()).toEqual([2]);
    await user.clear(document.querySelector("input.picker__input")!);
    await user.keyboard("Break{Enter}{Escape}");
    const labels = () =>
      backend.calls
        .filter((c) => c.cmd === "event_put")
        .flatMap((c) => Object.entries((c.args.delta as { labels?: Record<string, object> }).labels ?? {}));
    await waitFor(() => expect(Object.keys(Object.assign({}, ...labels().map((l) => l[1])))).toHaveLength(2));
    expect(new Set(labels().map((l) => l[0]))).toEqual(new Set(["hash-/card/DSC00001.JPG"]));
  });
});

describe("bursts", () => {
  it("are one tile with their number of frames, decided together", async () => {
    const { user } = await openGrid(burst);
    expect(tiles()).toHaveLength(3);
    expect(button("Burst of 3: show every frame (S)").textContent).toBe("3");
    await user.keyboard("{ArrowRight}");
    expect(bar().textContent).toContain("3 frames");
    await user.keyboard("a");
    expect(decided()).toEqual([2, 3, 0]);
    await user.keyboard("u");
    expect(decided()).toEqual([5, 0, 0]);
    expect(selected()).toEqual([]);
  });

  it("open and close, and show a mixed decision", async () => {
    const { user } = await openGrid(burst);
    await user.keyboard("{ArrowRight}s");
    expect(tiles()).toHaveLength(5);
    await user.keyboard("a{ArrowRight}xs");
    expect(tiles()).toHaveLength(3);
    expect(about(2)).toContain("3 frames, 1 of 3 kept");
    expect(bar().textContent).toContain("1 of 3 kept");
    const line = tile(2).parentElement!.querySelector(".grid-tile__line")!;
    expect([...line.children].map((i) => i.className)).toEqual(["is-keep", "is-reject", ""]);
    // The frame it was on, not the first of the burst.
    await user.keyboard("{Enter}");
    expect(shownPhoto()).toBe(name(3));
    await user.keyboard("g");
    expect(current()).toEqual([2]);
    await user.click(screen.getByRole("switch", { name: "Bursts" }));
    expect(tiles()).toHaveLength(5);
    expect(current()).toEqual([3]);
  });

  it("C compares the frames of the current one", async () => {
    const { user } = await openGrid(burst);
    await user.keyboard("{ArrowRight}c");
    expect(document.querySelectorAll(".compared")).toHaveLength(3);
  });
});

describe("filters", () => {
  it("move the current photo on when it is hidden", async () => {
    const { user } = await openGrid({ photos: 4 });
    await user.click(button(/^Undecided/));
    await user.keyboard("{ArrowRight}x");
    expect(current()).toEqual([3]);
    await user.keyboard("a");
    expect(current()).toEqual([4]);
    await user.keyboard("{Enter}");
    expect(shownPhoto()).toBe(name(4));
  });

  it("without a result say so and can be cleared", async () => {
    const { user } = await openGrid();
    await user.click(button(/^Kept/));
    expect(screen.getByText("No photos match this filter.")).toBeTruthy();
    expect(bar().textContent).toBe("");
    await user.keyboard("ax{ArrowDown}cnk{Enter}"); // nothing to act on
    expect(shownPhoto()).toBeUndefined();
    await user.click(button("Show all photos"));
    expect(tiles()).toHaveLength(3);
    expect(decided()).toEqual([3, 0, 0]);
  });

  it("stay when coming back from one photo", async () => {
    const { user } = await openGrid();
    await user.keyboard("a");
    await user.click(button(/^Kept/));
    await user.keyboard("gg");
    expect(button(/^Kept/).getAttribute("aria-pressed")).toBe("true");
  });

  const before: BackendOptions = {
    photos: 4,
    commands: {
      session_open: () => ({ photos: { "hash-/card/DSC00002.JPG": { kind: "reject", includeArw: false, newName: "" } }, videos: {}, names: [], otherComputers: 0 }),
      index_media: ({ paths }) =>
        (paths as string[]).map((path) => ({
          path,
          hash: `hash-${path}`,
          copied: path.includes("3.JPG") ? { hasArw: false, renamed: false } : path.includes("4.JPG") ? { hasArw: true, renamed: false } : null,
          meta: null,
          error: null,
        })),
    },
  };
  const earlier = () => screen.getByRole("combobox", { name: /^Photos already copied/ });

  it("bring back photos rejected before", async () => {
    const { user } = await openGrid(before);
    expect(within(earlier()).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Earlier", "Copied (1)", "Rejected earlier (1)", "Copied without RAW (1)",
    ]);
    await user.selectOptions(earlier(), "rejectedEarlier");
    expect(about(2)).toContain("rejected earlier");
    expect(maybe("Reject")).toBeNull();
    await user.click(button("Restore"));
    // Its last photo is gone: back to all.
    expect(numbersOf(".grid-tile")).toEqual([1, 2]);
    expect(decided()).toEqual([2, 0, 0]);
  });

  it("the RAW switch leaves a queued RAW alone, the key does both alike", async () => {
    const { user } = await openGrid(before);
    await user.selectOptions(screen.getByRole("combobox", { name: /categor/i }), "none");
    await user.keyboard("{Control>}a{/Control}");
    await user.click(button("Add RAW"));
    const both = () => [
      screen.getByRole("switch", { name: "RAW" }).getAttribute("aria-checked"),
      button("Add RAW").getAttribute("aria-pressed"),
    ];
    expect(both()).toEqual(["false", "true"]);
    await user.click(screen.getByRole("switch", { name: "RAW" }));
    expect(both()).toEqual(["true", "true"]);
    await user.click(screen.getByRole("switch", { name: "RAW" }));
    expect(both()).toEqual(["false", "true"]);
    await user.keyboard("r");
    expect(both()).toEqual(["true", "true"]);
    await user.keyboard("r");
    expect(both()).toEqual(["false", "false"]);
  });

  it("add a RAW left behind, and leave copied photos alone", async () => {
    const { user } = await openGrid(before);
    await user.selectOptions(earlier(), "noRaw");
    expect(maybe("Keep")).toBeNull();
    await user.click(button("Add RAW"));
    expect(about(3)).toContain("RAW will be added");
    await user.keyboard("r");
    expect(about(3)).toContain("copied without RAW");
    await user.selectOptions(earlier(), "copied");
    expect(maybe("Keep")).toBeNull();
    await user.keyboard("x");
    expect(about(4)).toContain("copied");
  });
});

describe("headings", () => {
  const event: BackendOptions["event"] = {
    event: { template: "bigEvent", date: "2026-01-01" },
    categories: {
      talk: { kind: "lecture", name: "Keynote", start: "08:00", end: "08:02", date: "2026-01-01", order: 0 },
      stage: { kind: "custom", name: "Stage", order: 1 },
    },
    labels: { "hash-/card/DSC00001.JPG": { stage: true } },
  };
  const heads = () => [...document.querySelectorAll(".grid-head")].map((h) => [...h.children].slice(0, -1).map((c) => c.textContent));

  it("are the talks, with their time and number of photos", async () => {
    await openGrid({ photos: 6, event });
    expect(heads()).toEqual([
      ["Keynote", "08:00-08:02", "4 photos"],
      ["Thu, Jan 1, 08:02", "2 photos"],
    ]);
    // A badge only for what the heading doesn't say.
    expect(document.querySelectorAll(".grid-badge")).toHaveLength(1);
    expect(tile(1).parentElement!.querySelector(".grid-badges")?.getAttribute("title")).toBe("Stage");
  });

  it("select their photos, also for a category", async () => {
    const { user } = await openGrid({ photos: 6, event });
    await user.click(button("Select: Keynote"));
    expect(selected()).toEqual([1, 2, 3, 4]);
    await user.click(button(/^Category: Thu/));
    expect(selected()).toEqual([5, 6]);
    expect(screen.getByRole("dialog", { name: "Categories of 2 photos" })).toBeTruthy();
  });

  it("can be by time or left out", async () => {
    const { user } = await openGrid({ photos: 6, event });
    const blocks = () => screen.getByRole("combobox", { name: /^Split by talk/ });
    await user.selectOptions(blocks(), "60");
    expect(heads()).toEqual([["Thu, Jan 1, 08:00-08:02", "6 photos"]]);
    await user.selectOptions(blocks(), "0");
    expect(heads()).toEqual([]);
    await user.selectOptions(blocks(), "lecture");
    expect(heads()).toHaveLength(2);
  });
});

describe("the menu", () => {
  it("has what is not on the bar", async () => {
    const { user } = await openGrid();
    await user.keyboard("a");
    await user.click(button("More"));
    const items = screen.getAllByRole("menuitem").map((m) => m.querySelector(".ui-menu__label")!.textContent);
    expect(items).toEqual(expect.arrayContaining(["Select all", "Name", "Category", "Talk by time", "Compare", "Clear decision", "Open in editor", "Copy 1 now"]));
    await user.click(screen.getByRole("menuitem", { name: /^Clear decision/ }));
    expect(decided()).toEqual([3, 0, 0]);
  });
});

describe("the name field", () => {
  it("offers names used before", async () => {
    expect(matching("k", ["Kasia", "kot", "Ania", "K"])).toEqual(["Kasia", "kot"]);
    expect(matching(" ", ["Kasia"])).toEqual([]);
    const session_open = () => ({ photos: {}, videos: {}, names: ["Kasia", "Kawa"], otherComputers: 0 });
    const { user } = await openGrid({ commands: { session_open } });
    await user.click(button("DSC00001"));
    await user.keyboard("k{ArrowUp}");
    const option = screen.getByRole("option", { name: "Kawa" });
    expect(option.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement?.getAttribute("aria-activedescendant")).toBe(option.id);
    await user.keyboard("{ArrowDown}{Enter}{Enter}");
    expect(button("Kasia")).toBeTruthy();
  });

  it("says when nothing usable is left", async () => {
    const { user } = await openGrid();
    await user.keyboard("n...");
    expect(bar().textContent).toContain("This can't be a file name");
  });
});

describe("many photos", () => {
  it("draws and asks previews only for those near the screen", async () => {
    const { backend } = await openGrid({ photos: 2000 });
    expect(tiles().length).toBeLessThan(80);
    await waitFor(() => expect(backend.count("get_previews")).toBeGreaterThan(1));
    const asked = backend.calls.filter((c) => c.cmd === "get_previews").flatMap((c) => c.args.items as unknown[]);
    expect(asked.length).toBeLessThan(100);
  });

  it("a held key moves on but doesn't decide again", async () => {
    await openGrid({ photos: 9 });
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    fireEvent.keyDown(document.body, { key: "ArrowRight", repeat: true });
    expect(current()).toEqual([3]);
    fireEvent.keyDown(document.body, { key: "a" });
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    fireEvent.keyDown(document.body, { key: "a", repeat: true });
    expect(decided()).toEqual([8, 1, 0]);
  });
});
