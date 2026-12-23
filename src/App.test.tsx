// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { openApp, openReview, shownPhoto } from "./test/app";

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const inGrid = () => document.querySelector(".grid-view") !== null;
const openDialog = () => document.querySelector<HTMLDialogElement>("dialog[open]");
const activeFrame = () => document.querySelector(".compare-cell.is-active .compare-cell__key")?.textContent;

/** Give an element the focus as Tab does, without walking there. */
function focus(el: HTMLElement) {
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
    expect(document.activeElement).toBe(document.body);
    await user.keyboard(" ");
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
    // False: the browser is told not to press it.
    expect(fireEvent.keyDown(accept, { key: "Enter" })).toBe(true);
    expect(fireEvent.keyDown(accept, { key: "Enter", repeat: true })).toBe(false);
  });
});

describe("compare", () => {
  async function openCompare() {
    const app = await openReview();
    await app.user.keyboard("c");
    await app.user.click(screen.getByRole("listitem", { name: /DSC00002/ }));
    await app.user.keyboard("c");
    expect(activeFrame()).toBe("1");
    return app;
  }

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
    focus(screen.getAllByRole("button", { name: "Reject" })[1]);
    expect(activeFrame()).toBe("2");
    await user.keyboard("a");
    expect(document.querySelectorAll(".compare-cell.is-accept")).toHaveLength(1);
    expect(document.querySelector(".compare-cell.is-active.is-accept")).toBeTruthy();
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

    // Held Enter must not run through the list.
    expect(fireEvent.keyDown(removeButtons()[0], { key: "Enter", repeat: true })).toBe(false);
    await user.keyboard("{Enter}");
    expect(removeButtons()).toHaveLength(0);
    expect(document.activeElement).toBe(screen.getByPlaceholderText(/^New category/));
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
    fireEvent.mouseDown(picker, { clientX: 10, clientY: 10 });
    expect(document.querySelector(".picker")).toBeNull();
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
