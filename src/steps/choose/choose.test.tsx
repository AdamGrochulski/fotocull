// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BackendOptions } from "../../test/backend";
import { openReview, shownPhoto } from "../../test/app";

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const raw = () => screen.getByRole("switch", { name: "RAW" }).getAttribute("aria-checked") === "true";
const summary = () => screen.getByRole("img", { name: /^Session/ }).getAttribute("aria-label");
const session = (kept: number, rejected: number, left: number) =>
  `Session: ${kept} kept, ${rejected} rejected, ${left} left of ${kept + rejected + left}`;
const frames = () => [...document.querySelectorAll(".frame")].map((f) => f.getAttribute("aria-label"));
const inStep = () => document.querySelector("[aria-current=step]")?.textContent;
/** Only the photo: the bars are hidden. */
const solo = () => document.querySelector(".shell.is-solo") !== null;
/** The photos as they would be copied. */
async function copied({ user, backend }: Awaited<ReturnType<typeof openReview>>) {
  await user.click(within(screen.getByRole("navigation", { name: "Steps" })).getByRole("button", { name: /^Done/ }));
  await user.click(button(/^Copy \d/));
  await waitFor(() => expect(backend.count("copy_media")).toBe(1));
  return backend.calls.find((c) => c.cmd === "copy_media")!.args.photos as Record<string, unknown>[];
}

/** Let photos decode: jsdom has no pictures. */
function withPictures() {
  vi.stubGlobal("fetch", async () => ({ ok: true, blob: async () => new Blob() }));
  vi.stubGlobal("createImageBitmap", async () => ({ width: 600, height: 400, close() {} }));
}
afterEach(() => void vi.unstubAllGlobals());

/** A copy of photos that goes well at once. */
function allCopied({ photos }: Record<string, unknown>) {
  const hashes = (photos as { hash: string }[]).map((p) => p.hash);
  const none = { filesCopied: 0, errors: [], alreadyCopied: [], failed: [], copied: 0, copiedHashes: [] };
  return {
    photos: { ...none, copied: hashes.length, filesCopied: hashes.length, copiedHashes: hashes },
    videos: none,
    cancelled: false,
  };
}

/** One photo, a burst of three, one more. */
const BURST: BackendOptions = { photos: 5, apart: [30, 1, 1, 30] };

describe("only this one", () => {
  it("keeps the frame with its RAW and name, rejects the rest and goes on", async () => {
    const app = await openReview(BURST);
    const { user } = app;
    await user.keyboard("{ArrowRight}{ArrowRight}r");
    await user.keyboard("n");
    await user.keyboard("Speaker{Enter}");
    expect(frames()).toEqual(["Frame 1, DSC00002", "Frame 2, DSC00003", "Frame 3, DSC00004"]);
    await user.keyboard("{Enter}");
    expect(shownPhoto()).toBe("DSC00005");
    expect(summary()).toBe(session(1, 2, 2));
    expect(await copied(app)).toMatchObject([{ jpgPath: "/card/DSC00003.JPG", includeArw: true, newName: "Speaker" }]);
  });

  it("is one undo step, back where Enter was pressed", async () => {
    const { user } = await openReview(BURST);
    await user.keyboard("{ArrowRight}{ArrowRight}{Enter}u");
    expect(shownPhoto()).toBe("DSC00003");
    expect(summary()).toBe(session(0, 0, 5));
  });

  it("rejects a frame kept before too, and undo brings it back", async () => {
    const { user } = await openReview(BURST);
    await user.keyboard("{ArrowRight}{ArrowUp}");
    expect(frames()[0]).toBe("Frame 1, DSC00002, kept");
    await user.keyboard("{Enter}");
    expect(summary()).toBe(session(1, 2, 2));
    await user.keyboard("u");
    expect(shownPhoto()).toBe("DSC00003");
    expect(frames()).toEqual(["Frame 1, DSC00002, kept", "Frame 2, DSC00003", "Frame 3, DSC00004"]);
  });

  it("leaves copied frames alone", async () => {
    const { user } = await openReview({ ...BURST, commands: { copy_media: allCopied } });
    await user.keyboard("{ArrowRight}{ArrowUp}");
    await user.click(within(screen.getByRole("navigation", { name: "Steps" })).getByRole("button", { name: /^Done/ }));
    await user.click(button(/^Copy 1/));
    await screen.findByRole("heading", { name: /^1\sphoto copied$/ });
    await user.click(within(screen.getByRole("navigation", { name: "Steps" })).getByRole("button", { name: /^Choose/ }));
    await user.click(button(/^Frame 2/));
    await user.keyboard("{Enter}{ArrowLeft}");
    expect(frames()).toEqual(["Frame 1, DSC00002, kept", "Frame 2, DSC00003, kept", "Frame 3, DSC00004, rejected"]);
    await user.click(button(/^Frame 1/));
    expect(screen.getByText("Copied")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Keep" })).toBeNull();
  });

  it("after the last burst comes Done", async () => {
    const { user } = await openReview({ photos: 3, apart: 1 });
    await user.keyboard("{Enter}");
    expect(inStep()).toBe("Done1");
  });

  it("isn't there without a burst", async () => {
    const { user } = await openReview();
    expect(screen.queryByRole("button", { name: "Only this one" })).toBeNull();
    await user.keyboard("{Enter}");
    expect(shownPhoto()).toBe("DSC00001");
    expect(summary()).toBe(session(0, 0, 3));
  });
});

describe("undo", () => {
  it.each([
    ["n", "Ania{Enter}", "Ania", false],
    ["r", "", "DSC00001", true],
  ])("takes back what the grid's %s gave a photo without a decision", async (key, typed, name, on) => {
    const app = await openReview();
    const { user } = app;
    await user.keyboard(`g${key}`);
    if (typed) await user.keyboard(typed);
    await user.keyboard("{Enter}");
    expect([shownPhoto(), raw()]).toEqual([name, on]);
    await user.keyboard("u");
    expect([shownPhoto(), raw()]).toEqual(["DSC00001", false]);
    await user.keyboard("a");
    expect(await copied(app)).toMatchObject([{ includeArw: false }]);
    expect((app.backend.calls.find((c) => c.cmd === "copy_media")!.args.photos as { newName?: string }[])[0].newName).toBeUndefined();
  });

  const toStep = (user: UserEvent, name: RegExp) =>
    user.click(within(screen.getByRole("navigation", { name: "Steps" })).getByRole("button", { name }));

  it("passes over what was copied to the change before it", async () => {
    const { user } = await openReview({ commands: { copy_media: allCopied } });
    await user.keyboard("{ArrowRight}x{ArrowLeft}{ArrowLeft}a");
    await toStep(user, /^Done/);
    await user.click(button(/^Copy 1/));
    await screen.findByRole("heading", { name: /^1\sphoto copied$/ });
    await toStep(user, /^Choose/);
    expect(summary()).toBe(session(1, 1, 1));
    await user.keyboard("u");
    expect([shownPhoto(), summary()]).toEqual(["DSC00002", session(1, 0, 2)]);
    // Nothing is left that could be taken back.
    expect((button("Undo") as HTMLButtonElement).disabled).toBe(true);
  });

  it("waits for a photo being copied, and works when the copy fails", async () => {
    let fail = (_: string) => {};
    const copy_media = () => new Promise((_, reject) => (fail = reject));
    const { user } = await openReview({ commands: { copy_media } });
    await user.keyboard("a");
    await toStep(user, /^Done/);
    await user.click(button(/^Copy 1/));
    await toStep(user, /^Choose/);
    await user.keyboard("u");
    expect(summary()).toBe(session(1, 0, 2));
    await act(async () => fail("disk"));
    await user.keyboard("u");
    expect([shownPhoto(), summary()]).toEqual(["DSC00001", session(0, 0, 3)]);
  });
});

describe("moving without deciding", () => {
  it("carries the name along a burst, as a choice only once it is used", async () => {
    const { user } = await openReview(BURST);
    const carried = () => screen.queryByText("from this burst") !== null;
    await user.keyboard("{ArrowRight}n");
    await user.keyboard("Ania{Enter}{ArrowRight}");
    expect([shownPhoto(), carried()]).toEqual(["Ania", true]);
    // Passed and come back to: it was never this frame's own.
    await user.keyboard("{ArrowRight}{ArrowLeft}");
    expect([shownPhoto(), carried()]).toEqual(["DSC00003", false]);
    await user.keyboard("{ArrowLeft}{ArrowRight}r");
    expect([shownPhoto(), raw(), carried()]).toEqual(["Ania", true, false]);
    await user.keyboard("{ArrowRight}{ArrowLeft}");
    expect([shownPhoto(), raw()]).toEqual(["Ania", true]);
    // Emptied, it stays empty.
    await user.keyboard("{ArrowRight}n");
    await user.keyboard("{Control>}a{/Control}{Delete}{Enter}r");
    expect([shownPhoto(), raw(), carried()]).toEqual(["DSC00004", false, false]);
  });

  it("keeps what was typed and switched as a draft", async () => {
    const app = await openReview();
    const { user } = app;
    await user.keyboard("rn");
    await user.keyboard("Stage{Enter}{ArrowRight}");
    expect([shownPhoto(), raw()]).toEqual(["DSC00002", false]);
    expect(summary()).toBe(session(0, 0, 3));
    await user.keyboard("{ArrowLeft}");
    expect([shownPhoto(), raw()]).toEqual(["Stage", true]);
    expect(summary()).toBe(session(0, 0, 3));
    await user.keyboard("a");
    expect(await copied(app)).toMatchObject([{ includeArw: true, newName: "Stage" }]);
  });

  it("a held arrow runs on, a held decision doesn't", async () => {
    await openReview({ photos: 6 });
    const hold = (key: string) => fireEvent.keyDown(document.body, { key, repeat: true });
    for (let i = 0; i < 3; i++) hold("ArrowRight");
    expect(shownPhoto()).toBe("DSC00004");
    hold("ArrowUp");
    expect(summary()).toBe(session(0, 0, 6));
  });

  it("the buttons say so and end where the photos do", async () => {
    const { user } = await openReview({ photos: 2 });
    expect((button("Previous") as HTMLButtonElement).disabled).toBe(true);
    await user.click(button("Next"));
    expect(shownPhoto()).toBe("DSC00002");
    expect((button("Next") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("2 of 2")).toBeTruthy();
    expect(summary()).toBe(session(0, 0, 2));
  });

  it("the classic keys decide with left and right, and draw them", async () => {
    const { user } = await openReview({ photos: 4, settings: { keyStyle: "classic" } });
    expect(button("Next").textContent).toBe("]");
    await user.keyboard("{ArrowRight}{ArrowLeft}");
    expect(summary()).toBe(session(1, 1, 2));
    await user.keyboard("]");
    expect(shownPhoto()).toBe("DSC00004");
    await user.keyboard("[[{ArrowUp}{ArrowDown}");
    expect(shownPhoto()).toBe("DSC00003");
    expect(summary()).toBe(session(1, 1, 2));
  });

  it("0 clears a decision, and a change of RAW doesn't decide anew", async () => {
    const { user } = await openReview();
    await user.keyboard("x{ArrowLeft}r");
    expect(raw()).toBe(true);
    expect(summary()).toBe(session(0, 1, 2));
    await user.keyboard("u");
    expect(raw()).toBe(false);
    await user.keyboard("0");
    expect(summary()).toBe(session(0, 0, 3));
  });
});

describe("the session line", () => {
  it("goes to the photo under a click", async () => {
    await openReview({ photos: 10 });
    const line = screen.getByRole("img", { name: /^Session/ });
    vi.spyOn(line, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 1000, 6));
    fireEvent.click(line, { clientX: 750 });
    expect(shownPhoto()).toBe("DSC00008");
    expect(summary()).toBe(session(0, 0, 10));
  });

  it("is there in the grid too, and moves it", async () => {
    const { user } = await openReview({ photos: 10 });
    await user.keyboard("g");
    const line = screen.getByRole("img", { name: /^Session/ });
    vi.spyOn(line, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 1000, 6));
    fireEvent.click(line, { clientX: 350 });
    expect(document.querySelector(".grid-tile.is-current")?.getAttribute("title")).toContain("DSC00004");
  });

  it("stays a few elements with thousands of photos", async () => {
    await openReview({ photos: 1500 });
    expect(document.querySelectorAll(".session-line *").length).toBeLessThan(4);
    expect(document.querySelectorAll("*").length).toBeLessThan(300);
  });
});

describe("the name", () => {
  const typing = () => document.activeElement?.tagName === "INPUT";

  it("Enter saves, Esc doesn't, the own name means none", async () => {
    const app = await openReview();
    const { user } = app;
    await user.click(button("DSC00001"));
    expect(typing()).toBe(true);
    await user.keyboard("Hall{Escape}");
    expect([shownPhoto(), typing()]).toEqual(["DSC00001", false]);
    await user.keyboard("n");
    await user.keyboard("Hall{Enter}");
    expect([shownPhoto(), typing()]).toEqual(["Hall", false]);
    await user.keyboard("n");
    await user.keyboard("DSC00001{Enter}a");
    expect(shownPhoto()).toBe("DSC00002");
    expect(await copied(app)).toMatchObject([{ newName: undefined }]);
  });

  it("offers names used before and warns about characters", async () => {
    const { user } = await openReview();
    await user.keyboard("n");
    await user.keyboard("Keynote{Enter}an");
    await user.keyboard("Key");
    expect(screen.getByRole("option", { name: "Keynote" })).toBeTruthy();
    await user.keyboard("{ArrowDown}{Enter}");
    expect(document.activeElement).toHaveProperty("value", "Keynote");
    await user.keyboard(": 1/2");
    expect(screen.getByText(/^Saved as Keynote- 1-2/)).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(typing()).toBe(false);
  });

  it("moving on with the mouse saves what was typed for that photo", async () => {
    const { user } = await openReview();
    await user.keyboard("n");
    await user.keyboard("Hall");
    await user.click(button("Next"));
    expect(shownPhoto()).toBe("DSC00002");
    await user.click(button("Previous"));
    expect(shownPhoto()).toBe("Hall");
  });
});

describe("only the photo", () => {
  it("Tab and Esc leave it, decisions work and show at the edge", async () => {
    const { user } = await openReview();
    await user.keyboard("{Tab}");
    expect(solo()).toBe(true);
    await user.keyboard("{ArrowUp}");
    const sign = () => document.querySelector<HTMLElement>(".photo__stage")!.dataset.sign;
    expect(sign()).toBe("accept");
    await waitFor(() => expect(sign()).toBeUndefined());
    await user.keyboard("{Tab}");
    expect([solo(), shownPhoto()]).toEqual([false, "DSC00002"]);
    await user.keyboard("{Tab}{Escape}");
    expect(solo()).toBe(false);
    await user.keyboard("{ArrowDown}");
    expect(sign()).toBeUndefined();
  });

  it("shows the way back at first, then only when the pointer moves", async () => {
    const { user } = await openReview();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await user.keyboard("{Tab}");
      expect(screen.getByRole("status").textContent).toContain("Tab or Esc");
      act(() => void vi.advanceTimersByTime(2100));
      expect(document.querySelector(".solo-exit")).toBeNull();
      fireEvent.pointerMove(window);
      expect(screen.queryByText(/Tab or Esc/)).toBeNull();
      fireEvent.click(document.querySelector(".solo-exit")!);
      expect(solo()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("Shift+Tab leads to the buttons, where Tab goes on and Esc lets go", async () => {
    const { user } = await openReview();
    await user.tab({ shift: true });
    expect(solo()).toBe(false);
    expect(document.activeElement).toBe(button("Keep"));
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(button("Reject"));
    await user.tab();
    expect(document.activeElement).toBe(button("Keep"));
    expect(solo()).toBe(false);
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(document.body);
    await user.keyboard("{Tab}");
    expect(solo()).toBe(true);
  });

  it("a click on a button doesn't take Tab away", async () => {
    const { user } = await openReview();
    await user.click(button("Focus"));
    act(() => button("Focus").focus());
    await user.keyboard("{Tab}");
    expect(solo()).toBe(true);
  });

  it("N brings the bar back for the name", async () => {
    const { user } = await openReview();
    await user.keyboard("{Tab}n");
    expect(solo()).toBe(false);
    expect(document.activeElement?.tagName).toBe("INPUT");
  });
});

describe("the right column", () => {
  it("is there for a burst, and leads to its frames", async () => {
    const { user } = await openReview(BURST);
    expect(document.querySelector(".photo__side")).toBeNull();
    await user.keyboard("{ArrowRight}");
    await user.click(button(/^Frame 3/));
    expect(shownPhoto()).toBe("DSC00004");
    expect(button(/^Frame 3/).getAttribute("aria-current")).toBe("true");
  });

  it("H and D show the histogram and the correction there", async () => {
    withPictures();
    const { user } = await openReview();
    await user.keyboard("hd");
    expect(screen.getByRole("region", { name: "Histogram" })).toBeTruthy();
    const slider = within(screen.getByRole("region", { name: "Correction" })).getByRole("slider", { name: /Exposure/ });
    fireEvent.change(slider, { target: { value: "1" } });
    expect(await screen.findByRole("button", { name: "Correction: this photo" })).toBeTruthy();
    await user.keyboard("\\");
    expect(document.querySelector(".viewer__corner")?.textContent).toBe("Before");
    await user.keyboard("hd");
    expect(document.querySelector(".photo__side")).toBeNull();
  });
});

describe("comparing", () => {
  const compared = () => [...document.querySelectorAll(".compared .name")].map((n) => n.textContent);
  async function pick(user: UserEvent) {
    await user.keyboard("{ArrowRight}c");
  }

  it("starts with the frames of the burst, and Esc puts all back", async () => {
    const { user } = await openReview(BURST);
    await pick(user);
    expect(button("Compare 3")).toBeTruthy();
    await user.keyboard("{ArrowUp}x");
    await user.keyboard("{Escape}");
    expect(summary()).toBe(session(0, 0, 5));
    await user.keyboard("c{Enter}");
    expect(compared()).toEqual(["DSC00002", "DSC00003", "DSC00004"]);
  });

  it("needs two photos", async () => {
    const { user } = await openReview();
    await user.keyboard("c");
    // The next one is marked from the start; Space takes the current one out.
    expect(button("Compare 2")).toBeTruthy();
    await user.keyboard(" ");
    expect((button("Compare 1") as HTMLButtonElement).disabled).toBe(true);
    await user.keyboard("{Enter}");
    expect(compared()).toEqual([]);
    await user.keyboard(" ");
    await user.click(button("Compare 2"));
    expect(compared()).toEqual(["DSC00001", "DSC00002"]);
  });

  it("undo there takes back a name given in the grid", async () => {
    const { user } = await openReview({ photos: 3, apart: 1 });
    await user.keyboard("gn");
    await user.keyboard("Ania{Enter}c");
    // The burst is one tile, so all its frames got it.
    expect(compared()).toEqual(["Ania", "Ania", "Ania"]);
    await user.keyboard("u");
    expect(compared()).toEqual(["DSC00001", "DSC00002", "DSC00003"]);
  });

  it("Close and Next photo are the ways out", async () => {
    const { user } = await openReview();
    await user.keyboard("cc");
    expect(document.querySelector(".top__tools")!.textContent).not.toContain("Done");
    await user.click(button("Close"));
    expect(shownPhoto()).toBe("DSC00001");
    await user.keyboard("cc");
    await user.keyboard("a");
    await user.click(button("Next photo"));
    expect(shownPhoto()).toBe("DSC00003");
  });

  it("the keys move and decide there, Enter goes on", async () => {
    const { user } = await openReview(BURST);
    await pick(user);
    await user.keyboard("c");
    await user.keyboard("{ArrowUp}{ArrowRight}{ArrowDown}3r");
    expect(screen.getByText("+ RAW").closest(".compared")?.textContent).toContain("DSC00004");
    await user.keyboard("n");
    await user.keyboard("Best{Enter} ");
    expect(compared()).toEqual(["DSC00002", "DSC00003", "Best"]);
    await user.keyboard("{Enter}");
    expect(shownPhoto()).toBe("DSC00005");
    expect(summary()).toBe(session(2, 1, 2));
  });
});

describe("in the photo's place", () => {
  it("a photo without a JPG says so and can be kept", async () => {
    const scan_source = () => ({
      photos: [{ baseName: "DSC00001", arwPath: "/card/DSC00001.ARW", sourceDir: "/card" }],
      videos: [],
      unreadable: [],
    });
    const { user } = await openReview({ commands: { scan_source } });
    expect(screen.getByText("Only a RAW, no JPG to show.")).toBeTruthy();
    expect(screen.queryByRole("switch", { name: "RAW" })).toBeNull();
    await user.keyboard("a");
    expect(inStep()).toBe("Done1");
  });

  it("a failed preview can be tried again", async () => {
    withPictures();
    let fail = true;
    const get_previews = ({ items }: Record<string, unknown>) =>
      (items as { hash: string }[]).map(({ hash }) => ({
        hash,
        info: fail ? null : { hash, thumb: "t", preview: "p", width: 6000, height: 4000, overPct: 0, underPct: 0 },
        error: fail ? "broken" : null,
      }));
    const { user } = await openReview({ commands: { get_previews } });
    expect(await screen.findByText("This photo couldn't be shown.")).toBeTruthy();
    fail = false;
    await user.click(button("Try again"));
    await waitFor(() => expect(screen.queryByText("This photo couldn't be shown.")).toBeNull());
  });

  it("a preview not made yet says it is coming", async () => {
    await openReview({ commands: { get_previews: () => new Promise(() => {}) } });
    expect(await screen.findByText("Preparing the photo...")).toBeTruthy();
  });
});

describe("the top bar", () => {
  const steps = () => screen.getByRole("navigation", { name: "Steps" }).textContent;
  it("counts what is left of the open tab, and of each on the switch", async () => {
    const { user } = await openReview({ videos: 2 });
    await user.keyboard("a");
    expect(button("Photos 2")).toBeTruthy();
    expect(steps()).toContain("2 left");
    await user.click(button("Videos 2"));
    await user.keyboard("a");
    expect(button("Videos 1")).toBeTruthy();
    expect(steps()).toContain("1 left");
    await user.click(within(screen.getByRole("navigation", { name: "Steps" })).getByRole("button", { name: /^Done/ }));
    expect(steps()).toContain("3 left");
  });
});

describe("clips", () => {
  async function openClips(videos: number) {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    const app = await openReview({ videos });
    await app.user.click(button(/^Videos/));
    return app;
  }

  it("have the photos' keys and line", async () => {
    const { user } = await openClips(4);
    await user.keyboard("{ArrowRight}");
    expect([shownPhoto(), summary()]).toEqual(["C0002", session(0, 0, 4)]);
    await user.keyboard("{ArrowUp}{ArrowDown}");
    expect(summary()).toBe(session(1, 1, 2));
    await user.keyboard("u");
    expect([shownPhoto(), summary()]).toEqual(["C0003", session(1, 0, 3)]);
  });

  it("a name stays without a decision and goes with one", async () => {
    const { user } = await openClips(2);
    await user.keyboard("n");
    await user.keyboard("Intro{Enter}{ArrowRight}{ArrowLeft}");
    expect([shownPhoto(), summary()]).toEqual(["Intro", session(0, 0, 2)]);
    await user.keyboard("a[[");
    expect([shownPhoto(), summary()]).toEqual(["Intro", session(1, 0, 1)]);
  });

  it("0 takes back the decision and leaves the latest name", async () => {
    const { user } = await openClips(2);
    await user.keyboard("n");
    await user.keyboard("Talk{Enter}{ArrowUp}{ArrowLeft}n");
    await user.keyboard("{Control>}a{/Control}Other{Enter}");
    expect([shownPhoto(), summary()]).toEqual(["Other", session(1, 0, 1)]);
    await user.keyboard("0");
    expect([shownPhoto(), summary()]).toEqual(["Other", session(0, 0, 2)]);
    await user.keyboard("u");
    expect([shownPhoto(), summary()]).toEqual(["Other", session(1, 0, 1)]);
  });

  it("the player reached with Tab has its own arrows and Space", async () => {
    const { user } = await openClips(2);
    const player = document.querySelector("video")!;
    player.tabIndex = 0; // as browsers have it with controls
    fireEvent.keyDown(document.body, { key: "Tab" });
    act(() => player.focus());
    await user.keyboard("{ArrowRight}{ArrowUp} ");
    expect([shownPhoto(), summary()]).toEqual(["C0001", session(0, 0, 2)]);
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
  });
});
