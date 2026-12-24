// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { openApp, openReview, shownPhoto } from "./test/app";

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const inGrid = () => document.querySelector(".grid-view") !== null;
const openDialog = () => document.querySelector<HTMLDialogElement>("dialog[open]");
const activeFrame = () => document.querySelector(".compare-cell.is-active .compare-cell__key")?.textContent;

/** From the single view, compare the first two photos. */
async function enterCompare(user: UserEvent) {
  await user.keyboard("c");
  await user.click(screen.getByRole("listitem", { name: /DSC00002/ }));
  await user.keyboard("c");
  expect(activeFrame()).toBe("1");
}

/** Give an element the focus as Tab does, without walking there. */
function focus(el: HTMLElement) {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Tab" });
  act(() => el.focus());
  expect(document.activeElement).toBe(el);
}

describe("a review from start to copy", () => {
  it("scans the card, takes decisions, undoes one and copies", async () => {
    const { backend, user } = await openApp();
    await user.click(await screen.findByRole("button", { name: /^Scan/ }));
    await user.click(await screen.findByRole("button", { name: /^Start review/ }));
    expect(shownPhoto()).toBe("DSC00001");

    await user.keyboard("a");
    expect(shownPhoto()).toBe("DSC00002");
    await user.keyboard("x");
    expect(shownPhoto()).toBe("DSC00003");
    await user.keyboard("u");
    expect(shownPhoto()).toBe("DSC00002");
    await user.click(button(/ Reject$/));
    await user.click(button(/^Accept/));
    expect(screen.getByRole("heading", { name: "Review complete" })).toBeTruthy();

    await user.keyboard("{Enter}");
    await waitFor(() => expect(backend.count("copy_media")).toBe(1));
    const { photos } = backend.calls.find((c) => c.cmd === "copy_media")!.args;
    expect(photos).toMatchObject([
      { jpgPath: "/card/DSC00001.JPG", includeArw: false },
      { jpgPath: "/card/DSC00003.JPG", includeArw: false },
    ]);
  });

  it("decides in the grid and goes back to the single view", async () => {
    const { user } = await openReview();
    await user.keyboard("g");
    await user.keyboard("a");
    expect(screen.getByText("1 kept")).toBeTruthy();
    await user.keyboard("{ArrowRight}x");
    expect(screen.getByText("1 rejected")).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(inGrid()).toBe(false);
    expect(shownPhoto()).toBe("DSC00002");
  });

  it("adds a category in the event window", async () => {
    const { user } = await openReview();
    await user.keyboard("e");
    const dialog = within(screen.getByRole("dialog"));
    await user.type(dialog.getByPlaceholderText(/^New category/), "Stage{Enter}");
    expect(dialog.getByDisplayValue("Stage")).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(openDialog()).toBeNull());
    expect(shownPhoto()).toBe("DSC00001");
  });
});

describe("keys on a focused control", () => {
  it("Space on Grid opens the grid and decides nothing", async () => {
    const { user } = await openReview();
    focus(button("Grid"));
    await user.keyboard(" ");
    expect(inGrid()).toBe(true);
    expect(screen.getByText("3 left")).toBeTruthy();
  });

  it("other shortcuts still work there", async () => {
    const { user } = await openReview();
    focus(button("Grid"));
    await user.keyboard("a");
    expect(shownPhoto()).toBe("DSC00002");
  });

  it("Space accepts after a mouse click on a toolbar button", async () => {
    const { user } = await openReview();
    const more = screen.getByTitle("All shortcuts (?)");
    const pressed = vi.fn();
    more.addEventListener("click", pressed);
    await user.click(more);
    await user.keyboard(" ");
    // Let go, so it isn't outlined.
    expect(document.activeElement).toBe(document.body);
    expect(shownPhoto()).toBe("DSC00002");
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it("a button pressed from the keyboard keeps the focus", async () => {
    const { user } = await openReview();
    // The mouse was used before: only the last input counts.
    await user.click(document.querySelector<HTMLElement>(".review-name")!);
    const more = screen.getByTitle("All shortcuts (?)");
    focus(more);
    await user.keyboard(" ");
    expect(document.activeElement).toBe(more);
    expect(shownPhoto()).toBe("DSC00001");
  });

  it("Space on the ARW checkbox toggles it, again and again", async () => {
    const { user } = await openReview();
    const arw = screen.getByRole<HTMLInputElement>("checkbox", { name: "+ ARW" });
    focus(arw);
    await user.keyboard(" ");
    expect(arw.checked).toBe(true);
    await user.keyboard(" ");
    expect(arw.checked).toBe(false);
    expect(shownPhoto()).toBe("DSC00001");
  });

  it("Space accepts after a mouse click on the ARW label", async () => {
    const { user } = await openReview();
    await user.click(screen.getByText("+ ARW"));
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "+ ARW" }).checked).toBe(true);
    await user.keyboard(" ");
    expect(shownPhoto()).toBe("DSC00002");
  });

  it.each([
    ["+ ARW", undefined],
    ["Sync zoom", "compare"],
    ["ARW", "compare"],
  ])("a checkbox focused after a click on its label (%s) leaves Space alone", async (name, view) => {
    // WebKitGTK focuses it when the click is over.
    const { user } = await openReview();
    if (view) await enterCompare(user);
    const box = screen.getAllByRole<HTMLInputElement>("checkbox", { name })[0];
    const before = box.checked;
    await user.click(box.parentElement!.querySelector("span")!);
    act(() => box.focus());
    await user.keyboard(" ");
    if (view) expect(box.checked).toBe(!before);
    else expect(shownPhoto()).toBe("DSC00002");
  });

  it.each(["[MouseRight]", "[MouseMiddle]"])("Space accepts after %s on a button", async (keys) => {
    const { user } = await openReview();
    await user.pointer({ keys, target: button(/ Reject$/) });
    await user.keyboard(" ");
    expect(shownPhoto()).toBe("DSC00002");
    await user.keyboard("g");
    expect(screen.getByText("1 kept")).toBeTruthy();
  });

  it("a key held during the click changes nothing", async () => {
    const { user } = await openReview();
    const reject = button(/ Reject$/);
    await user.keyboard("{Shift>}");
    await user.pointer({ keys: "[MouseLeft>]", target: reject });
    fireEvent.keyDown(reject, { key: "Shift", repeat: true });
    await user.pointer({ keys: "[/MouseLeft]", target: reject });
    await user.keyboard("{/Shift} g");
    expect(screen.getByText("1 rejected")).toBeTruthy();
    expect(screen.getByText("1 kept")).toBeTruthy();
  });

  it("Enter does nothing on a button clicked with the mouse", async () => {
    const { user } = await openReview();
    await user.click(button(/^Accept/));
    // False: the browser is told not to press it.
    expect(fireEvent.keyDown(button(/^Accept/), { key: "Enter" })).toBe(false);
    expect(shownPhoto()).toBe("DSC00002");
  });

  it("a mouse click on a button reached with Tab gives Space back", async () => {
    const { user } = await openReview();
    focus(button(/ Reject$/));
    await user.click(button(/ Reject$/));
    await user.keyboard(" g");
    expect(screen.getByText("1 rejected")).toBeTruthy();
    expect(screen.getByText("1 kept")).toBeTruthy();
  });

  it("Enter pressed on past the last photo doesn't copy", async () => {
    const { backend, user } = await openReview();
    focus(button(/^Accept/));
    await user.keyboard("{Enter}{Enter}{Enter}");
    expect(document.activeElement).toBe(button(/Back to last photo/));
    await user.keyboard("{Enter}");
    expect(shownPhoto()).toBe("DSC00003");
    await user.keyboard("{Enter}{Enter}");
    expect(backend.count("copy_media")).toBe(0);
  });

  it("the first Space after the last undo does nothing", async () => {
    const { user } = await openReview();
    await user.keyboard("a");
    focus(button("Undo"));
    await user.keyboard(" ");
    expect(shownPhoto()).toBe("DSC00001");
    act(() => button("Undo").blur()); // browsers do it when it is disabled
    await user.keyboard(" ");
    expect(shownPhoto()).toBe("DSC00001");
    await user.keyboard(" ");
    expect(shownPhoto()).toBe("DSC00002");
  });

  it("the first Space after a removed category does nothing, held or not", async () => {
    const { user } = await openReview({
      event: {
        event: { template: "party" },
        categories: { one: { kind: "custom", name: "One", order: 1 } },
        labels: { "hash-/card/DSC00001.JPG": { one: true } },
      },
    });
    focus(button(/One$/));
    await user.keyboard("{Enter}");
    expect(document.querySelector(".label-chip__name")).toBeNull();
    fireEvent.keyDown(document.body, { key: " ", repeat: true });
    await user.keyboard(" ");
    expect(shownPhoto()).toBe("DSC00001");
    // Another key first: Space is the view's again.
    await user.keyboard("] ");
    expect(shownPhoto()).toBe("DSC00003");
  });

  it("moving in the grid takes Enter over from a filter", async () => {
    const { user } = await openReview();
    await user.keyboard("g");
    focus(button("Undecided"));
    await user.keyboard("{ArrowRight}{Enter}");
    expect(inGrid()).toBe(false);
    expect(shownPhoto()).toBe("DSC00002");
  });

  it("Enter on a grid filter filters", async () => {
    const { user } = await openReview();
    await user.keyboard("g");
    focus(button("Rejected"));
    await user.keyboard("{Enter}");
    expect(inGrid()).toBe(true);
    expect(button("Rejected").getAttribute("aria-pressed")).toBe("true");
  });

  it("Enter opens the photo after a mouse click on a filter", async () => {
    const { user } = await openReview();
    await user.keyboard("g");
    await user.click(button("Undecided"));
    await user.keyboard("{Enter}");
    expect(shownPhoto()).toBe("DSC00001");
  });

  it("Enter on Back to last photo goes back without copying", async () => {
    const { backend, user } = await openReview({ photos: 1 });
    await user.keyboard("a");
    focus(button(/Back to last photo/));
    await user.keyboard("{Enter}");
    expect(shownPhoto()).toBe("DSC00001");
    expect(backend.count("copy_media")).toBe(0);
  });

  it("held Enter presses a button once", async () => {
    await openReview();
    const accept = button(/^Accept/);
    focus(accept);
    // False: the browser is told not to press it.
    expect(fireEvent.keyDown(accept, { key: "Enter" })).toBe(true);
    expect(fireEvent.keyDown(accept, { key: "Enter", repeat: true })).toBe(false);
  });
});

describe("compare", () => {
  async function openCompare() {
    const app = await openReview();
    await enterCompare(app.user);
    return app;
  }
  const rejects = () => screen.getAllByRole("button", { name: "Reject" });
  const verdicts = () =>
    [...document.querySelectorAll(".compare-cell")].map((c) => /is-(accept|reject)/.exec(c.className)?.[1]);

  it("Tab moves the focus, [ and ] the frame", async () => {
    const { user } = await openCompare();
    await user.tab();
    expect(document.activeElement).toBe(button(/ Back$/));
    expect(activeFrame()).toBe("1");
    await user.keyboard("]");
    expect(activeFrame()).toBe("2");
    await user.keyboard("]");
    expect(activeFrame()).toBe("1");
    await user.keyboard("[["); // one [, escaped
    expect(activeFrame()).toBe("2");
    await user.keyboard("1");
    expect(activeFrame()).toBe("1");
  });

  it("the keys act on the frame that has the focus", async () => {
    const { user } = await openCompare();
    focus(rejects()[1]);
    expect(activeFrame()).toBe("2");
    await user.keyboard("a");
    expect(verdicts()).toEqual([undefined, "accept"]);
  });

  it("Space doesn't press a button of the frame just left", async () => {
    const { user } = await openCompare();
    focus(rejects()[0]);
    await user.keyboard("] ");
    act(() => rejects()[0].focus()); // not by Tab
    expect(activeFrame()).toBe("2");
    expect(verdicts()).toEqual([undefined, undefined]);
  });

  it.each([
    ["a closed window", async (user: UserEvent) => {
      await user.keyboard("k");
      expect(openDialog()).toBeTruthy();
      await user.keyboard("{Escape}");
      await waitFor(() => expect(openDialog()).toBeNull());
    }],
    ["the app coming back to the front", async () => {
      const el = document.activeElement as HTMLElement;
      act(() => el.blur());
      act(() => el.focus());
    }],
  ])("%s doesn't move the frame", async (_, leave) => {
    const { user } = await openCompare();
    focus(rejects()[0]);
    // A press that takes the frame but not the focus.
    fireEvent.pointerDown(document.querySelectorAll(".compare-cell")[1]);
    expect(activeFrame()).toBe("2");
    await leave(user);
    expect(activeFrame()).toBe("2");
    await user.keyboard("a");
    expect(verdicts()).toEqual([undefined, "accept"]);
  });
});

describe("keys while a window is open", () => {
  const threeCategories = {
    event: { template: "party" as const },
    categories: {
      one: { kind: "custom" as const, name: "One", order: 1 },
      two: { kind: "custom" as const, name: "Two", order: 2 },
    },
  };

  it("deleting a category moves the focus on and leaves the photo alone", async () => {
    const { user } = await openReview({ event: threeCategories });
    await user.keyboard("e");
    const removeButtons = () => within(openDialog()!).queryAllByTitle(/^Delete the category/);
    expect(removeButtons()).toHaveLength(2);
    await user.click(removeButtons()[1]);
    expect(removeButtons()).toHaveLength(1);
    expect(document.activeElement).toBe(removeButtons()[0]);
    await user.keyboard("a");
    expect(shownPhoto()).toBe("DSC00001");

    // Held Enter must not run through the list; held Tab goes on.
    expect(fireEvent.keyDown(removeButtons()[0], { key: "Enter", repeat: true })).toBe(false);
    expect(fireEvent.keyDown(removeButtons()[0], { key: "Tab", repeat: true })).toBe(true);
    await user.keyboard("{Enter}");
    expect(removeButtons()).toHaveLength(0);
    expect(document.activeElement).toBe(screen.getByPlaceholderText(/^New category/));
  });

  it.each([true, false])("a category in use is deleted only when confirmed (%s)", async (confirms) => {
    const { backend, user } = await openReview({
      confirms,
      event: { ...threeCategories, labels: { "hash-/card/DSC00001.JPG": { one: true } } },
    });
    await user.keyboard("e");
    const removeButtons = () => within(openDialog()!).queryAllByTitle(/^Delete the category/);
    await user.click(removeButtons()[0]);
    await waitFor(() => expect(backend.count("plugin:dialog|message")).toBe(1));
    await waitFor(() => expect(removeButtons()).toHaveLength(confirms ? 1 : 2));
  });

  it.each([
    ["the event window", "e"],
    ["the settings", "{Control>},{/Control}"],
    ["the category list", "k"],
    ["the camera clock", "t"],
  ])("%s has every key when nothing in it is focused", async (_, open) => {
    const { user } = await openReview();
    await user.keyboard(open);
    const dialog = openDialog()!;
    act(() => (document.activeElement as HTMLElement).blur());
    expect(document.activeElement).toBe(document.body);
    const legend = document.querySelector(".review-keys")!.textContent;
    await user.keyboard("ax g?{ArrowRight}{Backspace}");
    expect(openDialog()).toBe(dialog);
    expect(shownPhoto()).toBe("DSC00001");
    expect(document.querySelector(".review-keys")!.textContent).toBe(legend);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(openDialog()).toBeNull());
    await user.keyboard("a");
    expect(shownPhoto()).toBe("DSC00002");
  });

  it("Esc gives the focus back to the button that opened the list", async () => {
    const { user } = await openReview();
    focus(button("+ category"));
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(document.querySelector(".picker__input"));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(document.querySelector(".picker")).toBeNull());
    expect(document.activeElement).toBe(button("+ category"));
  });

  it("a window opened with the mouse leaves Space to the review", async () => {
    const { user } = await openReview();
    await user.click(button("+ category"));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(document.querySelector(".picker")).toBeNull());
    await user.keyboard(" ");
    expect(shownPhoto()).toBe("DSC00002");
  });

  it("a press on the backdrop closes the list, one inside doesn't", async () => {
    const { user } = await openReview();
    await user.keyboard("k");
    const picker = openDialog()!;
    vi.spyOn(picker, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 100, 200, 200));
    fireEvent.mouseDown(picker, { clientX: 110, clientY: 110 });
    expect(openDialog()).toBe(picker);
    // Prevented: the press would take the focus just given back.
    expect(fireEvent.mouseDown(picker, { clientX: 10, clientY: 10 })).toBe(false);
    expect(document.querySelector(".picker")).toBeNull();
  });

  it("Tab and a click on the title keep the category list usable", async () => {
    const { user } = await openReview({ event: threeCategories });
    await user.keyboard("k");
    const input = document.activeElement;
    expect(input).toBe(document.querySelector(".picker__input"));
    await user.tab();
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(input);
    await user.click(document.querySelector<HTMLElement>(".picker__title")!);
    expect(document.activeElement).toBe(input);
    await user.click(screen.getByRole("option", { name: /One/ }));
    expect(document.activeElement).toBe(input);
    await user.keyboard("two{Enter}{Escape}");
    await waitFor(() => expect(document.querySelector(".picker")).toBeNull());
    expect([...document.querySelectorAll(".label-chip__name")].map((e) => e.textContent)).toEqual(["One", "Two"]);
  });

  it("the Enter that opened the category list doesn't pick when held", async () => {
    const { user } = await openReview({ event: threeCategories });
    focus(button("+ category"));
    await user.keyboard("{Enter}");
    fireEvent.keyDown(document.activeElement!, { key: "Enter", repeat: true });
    expect(document.querySelector(".label-chip__name")).toBeNull();
    await user.keyboard("{Enter}");
    expect(document.querySelector(".label-chip__name")?.textContent).toBe("One");
  });

  it("typing and Enter in the category list label the photo", async () => {
    const { user } = await openReview({ event: threeCategories });
    await user.keyboard("k");
    await user.keyboard("two{Enter}{Escape}");
    await waitFor(() => expect(document.querySelector(".picker")).toBeNull());
    expect(document.querySelector(".label-chip__name")?.textContent).toBe("Two");
  });
});

describe("the camera clock", () => {
  const time = () => document.querySelector(".capture-time")?.textContent;

  it("without an EXIF time focuses Close, and Esc closes it", async () => {
    const { user } = await openReview({ exif: false });
    await user.keyboard("t");
    expect(document.activeElement).toBe(within(openDialog()!).getByRole("button", { name: "Close" }));
    await user.keyboard("a");
    expect(shownPhoto()).toBe("DSC00001");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(document.querySelector(".clockfix")).toBeNull());
    expect(shownPhoto()).toBe("DSC00001");
  });

  it("Enter saves from the field and clears on No offset", async () => {
    const { user } = await openReview();
    expect(time()).toBe("08:00:00");
    await user.keyboard("t");
    // Held since it opened the window.
    fireEvent.keyDown(document.activeElement!, { key: "Enter", repeat: true });
    expect(document.querySelector(".clockfix")).toBeTruthy();
    await user.keyboard("10:00{Enter}");
    expect(document.querySelector(".clockfix")).toBeNull();
    expect(time()).toContain("10:00:00");

    await user.keyboard("t");
    focus(button("No offset"));
    await user.keyboard("{Enter}");
    expect(document.querySelector(".clockfix")).toBeNull();
    expect(time()).toBe("08:00:00");
  });
});

describe("the videos", () => {
  const playing = () => vi.mocked(HTMLMediaElement.prototype.play).mock.calls.length;

  async function openVideos(videos: number) {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    const app = await openReview({ videos });
    await app.user.click(screen.getByRole("tab", { name: /^Videos/ }));
    return app;
  }

  it("Space plays after a mouse click on Accept", async () => {
    const { user } = await openVideos(2);
    expect(shownPhoto()).toBe("C0001");
    await user.click(button("Accept"));
    expect(shownPhoto()).toBe("C0002");
    await user.keyboard(" ");
    expect(playing()).toBe(1);
    expect(shownPhoto()).toBe("C0002");
  });

  it("Enter on a focused Accept accepts, and doesn't copy after the last", async () => {
    const { backend, user } = await openVideos(1);
    focus(button("Accept"));
    await user.keyboard("{Enter}{Enter}");
    expect(shownPhoto()).toBe("C0001");
    expect(playing()).toBe(0);
    await user.keyboard("a{Enter}");
    await waitFor(() => expect(backend.count("copy_media")).toBe(1));
    expect(backend.calls.find((c) => c.cmd === "copy_media")!.args.videos).toMatchObject([{ path: "/card/C0001.MP4" }]);
  });
});

describe("the shortcut list", () => {
  it.each([1, 2])("starts folded in every test (%i)", async () => {
    const { user } = await openReview();
    expect(screen.getByTitle("All shortcuts (?)").textContent).toMatch(/more/);
    await user.keyboard("?");
    expect(screen.getByTitle("All shortcuts (?)").textContent).not.toMatch(/more/);
  });
});
