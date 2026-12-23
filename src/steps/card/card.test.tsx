// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "../../App";
import type { Card } from "../../lib/cards";
import type { DirStatus } from "../../types/fs";
import type { SessionDelta, StoredDecision } from "../../lib/session";
import { openReview, shownPhoto } from "../../test/app";
import { mockBackend, type BackendOptions } from "../../test/backend";

const SONY: Card = { id: "sony", path: "/media/SONY", label: "SONY_A6000" };
const BARE: Card = { id: "bare", path: "E:\\", label: null };
const FINE: DirStatus = { exists: true, isDir: true, readable: true, writable: true, overlaps: false };
const photo = (n: number) => ({ baseName: `DSC0000${n}`, jpgPath: `/c/${n}.JPG`, arwPath: `/c/${n}.ARW`, sourceDir: "/c" });

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const heading = (name: string) => screen.findByRole("heading", { level: 1, name });
const step = (name: RegExp) => within(screen.getByRole("navigation")).getByRole("button", { name });

/** A job that ends when told; `cancel_job` ends it too. */
function held<T>() {
  let end = (_: T) => {};
  let fail = (_: unknown) => {};
  return {
    run: () => new Promise<T>((resolve, reject) => ((end = resolve), (fail = reject))),
    end: (v: T) => act(async () => end(v)),
    cancel: () => (fail("cancelled"), true),
  };
}

/** The app with these cards connected; `connect` changes them. */
async function open(cards: Card[], options: BackendOptions & { stored?: Record<string, unknown> } = {}) {
  let now = cards;
  const { stored = {}, commands, ...rest } = options;
  const store: Record<string, unknown> = {
    sourceDir: "/photos/Import",
    destDir: "/dest",
    settings: { language: "en", detectFaces: false },
    ...stored,
  };
  const backend = mockBackend({
    ...rest,
    commands: {
      find_cards: () => ({ cards: now, busy: false }),
      "plugin:store|get": ({ key }) => [store[key as string] ?? null, store[key as string] != null],
      "plugin:store|set": ({ key, value }) => void (store[key as string] = value),
      cancel_job: () => true,
      ...commands,
    },
  });
  const user = userEvent.setup();
  render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  await screen.findByRole("main"); // the settings are loaded first
  await waitFor(() => expect(screen.queryByText("Looking for a card...")).toBeNull());
  const look = () => act(async () => void document.dispatchEvent(new Event("visibilitychange")));
  const connect = (next: Card[]) => ((now = next), look());
  const scans = () => backend.calls.filter((c) => c.cmd === "scan_source").map((c) => c.args.path);
  /** Long enough for a scan that shouldn't start. */
  const settle = async () => {
    await look();
    await act(() => new Promise((r) => setTimeout(r, 30)));
  };
  return { backend, user, store, connect, scans, settle };
}

describe("one card", () => {
  it("is scanned by itself, once", async () => {
    const { scans, settle, connect, store } = await open([SONY]);
    await heading("Card SONY_A6000");
    expect(await screen.findByText(/^3 new photos from January 1/)).toBeTruthy();
    await settle();
    await connect([{ ...SONY }]);
    expect(scans()).toEqual(["/media/SONY"]);
    // Found again by itself, so the last folder stays the last folder.
    expect(store.sourceDir).toBe("/photos/Import");
    expect((store.settings as { recentSources: string[] }).recentSources).toEqual([]);
  });

  it("put in while the step waits starts too", async () => {
    const { scans, connect } = await open([]);
    expect(await heading("Connect a card or choose a folder")).toBeTruthy();
    expect(screen.getByText("Last folder")).toBeTruthy();
    expect(scans()).toEqual([]);
    await connect([BARE]);
    await heading("SD card (E:)");
    await screen.findByText(/^3 new photos/);
    expect(scans()).toEqual(["E:\\"]);
  });

  it("doesn't start again after Cancel, only when asked", async () => {
    const job = held<unknown>();
    const { scans, settle, user, connect } = await open([SONY], { commands: { scan_source: job.run, cancel_job: job.cancel } });
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(button("Scan").disabled).toBe(false));
    await settle();
    await connect([SONY]);
    expect(scans()).toHaveLength(1);
    await user.click(button("Scan"));
    await waitFor(() => expect(scans()).toHaveLength(2));
  });

  it("doesn't start again after coming back from Choose, nor interrupts it", async () => {
    const { scans, settle, user, connect } = await open([SONY]);
    await user.click(await screen.findByRole("button", { name: "Start choosing" }));
    await user.keyboard("a");
    await connect([SONY, BARE]);
    await connect([BARE]);
    expect(shownPhoto()).toBe("DSC00002");
    await user.click(step(/^Card/));
    expect(await screen.findByText(/^The card was taken out. Put it back/)).toBeTruthy();
    expect(screen.getByText(/Also connected: SD card \(E:\)/)).toBeTruthy();
    await settle();
    expect(scans()).toHaveLength(1);
    await user.click(button("Back to choosing"));
    expect(shownPhoto()).toBe("DSC00002");
  });

  it("finished and still in the reader waits after New card; the next one starts", async () => {
    const { scans, settle, user, connect } = await open([SONY], {
      photos: 1,
      commands: {
        copy_media: () => ({
          photos: { copied: 1, filesCopied: 1, errors: [], copiedHashes: ["hash-/card/DSC00001.JPG"], alreadyCopied: [], failed: [] },
          videos: { copied: 0, filesCopied: 0, errors: [], copiedHashes: [], alreadyCopied: [], failed: [] },
          cancelled: false,
        }),
      },
    });
    await user.click(await screen.findByRole("button", { name: "Start choosing" }));
    await user.keyboard("a");
    await user.click(button(/^Copy 1/));
    await user.click(await screen.findByRole("button", { name: "New card" }));
    await heading("Connect the next card");
    expect(screen.getByText("Already scanned")).toBeTruthy();
    await settle();
    expect(scans()).toHaveLength(1);
    await connect([]);
    await connect([BARE]);
    await waitFor(() => expect(scans()).toEqual(["/media/SONY", "E:\\"]));
  });

  it("doesn't take over from a folder picked by hand", async () => {
    const { scans, settle, user } = await open([SONY], {
      stored: { settings: { language: "en", detectFaces: false, recentSources: ["/photos/Trip"] } },
    });
    await screen.findByText(/^3 new photos/);
    await user.click(button("Other folder"));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Trip/ }));
    await heading("Trip");
    await screen.findByText(/^3 new photos/);
    await settle();
    expect(scans()).toEqual(["/media/SONY", "/photos/Trip"]);
  });
});

describe("a folder picked while a card starts behind the window", () => {
  it("stops that scan and has its own", async () => {
    let answer = (_: string) => {};
    const job = held<unknown>();
    let first = true;
    const { scans, user, connect } = await open([], {
      commands: {
        "plugin:dialog|open": () => new Promise((r) => (answer = r)),
        scan_source: () => (first ? ((first = false), job.run()) : { photos: [photo(1)], videos: [], unreadable: [] }),
        cancel_job: job.cancel,
      },
    });
    await user.click(button("Choose folder"));
    await connect([SONY]);
    await screen.findByRole("button", { name: "Cancel" });
    await act(async () => answer("/photos/Trip"));
    await heading("Trip");
    await screen.findByText(/^1 new photo /);
    expect(scans()).toEqual(["/media/SONY", "/photos/Trip"]);
  });
});

describe("several cards", () => {
  it("are rows to choose from", async () => {
    const { scans, settle, user } = await open([SONY, BARE]);
    await heading("Which card?");
    await settle();
    expect(scans()).toEqual([]);
    await user.click(button(/^SD card \(E:\)/));
    await screen.findByText(/^3 new photos/);
    expect(scans()).toEqual(["E:\\"]);
  });

  it("a second one during a scan is offered after it", async () => {
    const job = held<unknown>();
    const { scans, user, connect } = await open([SONY], { commands: { scan_source: job.run } });
    await screen.findByRole("button", { name: "Cancel" });
    await connect([SONY, BARE]);
    expect(screen.queryByText(/Also connected/)).toBeNull();
    await job.end({ photos: [photo(1)], videos: [], unreadable: [] });
    await screen.findByText(/^1 new photo/);
    expect(scans()).toHaveLength(1);
    await user.click(button("Scan it"));
    await waitFor(() => expect(scans()).toEqual(["/media/SONY", "E:\\"]));
  });
});

describe("a card taken out", () => {
  it("during the scan stops it, and starts it anew when back", async () => {
    const job = held<unknown>();
    const { scans, connect, backend } = await open([SONY], { commands: { scan_source: job.run, cancel_job: job.cancel } });
    await screen.findByRole("button", { name: "Cancel" });
    await connect([]);
    expect((await screen.findByRole("alert")).textContent).toMatch(/^The card was taken out before the scan ended/);
    expect(backend.count("cancel_job")).toBe(1);
    expect(step(/^Choose/)).toHaveProperty("disabled", true);
    await connect([SONY]);
    await waitFor(() => expect(scans()).toHaveLength(2));
  });

  it("just before the end leaves no half result", async () => {
    let cards = [SONY];
    const job = held<unknown>();
    await open([], { commands: { find_cards: () => ({ cards, busy: false }), scan_source: job.run } });
    await screen.findByRole("button", { name: "Cancel" });
    cards = [];
    await job.end({ photos: [photo(1)], videos: [], unreadable: [{ path: "/media/SONY/DCIM/101", error: "gone" }] });
    expect((await screen.findByRole("alert")).textContent).toMatch(/^The card was taken out before the scan ended/);
    expect(screen.queryByText(/new photo/)).toBeNull();
  });

  it("after the scan keeps the decisions", async () => {
    const saved: unknown[] = [];
    const { user, connect } = await open([SONY], { commands: { session_put: (a) => (saved.push(a), null) } });
    await user.click(await screen.findByRole("button", { name: "Start choosing" }));
    await user.keyboard("a");
    await user.click(step(/^Card/));
    await connect([]);
    expect(await screen.findByText(/^The card was taken out. Put it back/)).toBeTruthy();
    await waitFor(() => expect(JSON.stringify(saved)).toContain("DSC00001"));
    await user.click(button("Back to choosing"));
    expect(shownPhoto()).toBe("DSC00002");
  });
});

describe("the destination", () => {
  it("comes first on the first run, and the scan follows it", async () => {
    const { scans, settle, user } = await open([SONY], {
      stored: { sourceDir: null, destDir: null },
      commands: { "plugin:dialog|open": () => "/photos/New" },
    });
    await heading("Card SONY_A6000");
    expect(screen.getByText(/^First choose where kept photos go/)).toBeTruthy();
    await settle();
    expect(scans()).toEqual([]);
    await user.click(button("Choose where to save"));
    await screen.findByText(/^3 new photos/);
    expect(scans()).toEqual(["/media/SONY"]);
  });

  it("without a card is asked for too", async () => {
    await open([], { stored: { sourceDir: null, destDir: null } });
    await heading("Choose where kept photos go");
    expect(button("Choose where to save").className).toContain("main");
    expect(screen.queryByText("Recent folders")).toBeNull();
  });

  it.each([
    [{ overlaps: true, writable: null }, /overlaps the source/],
    [{ writable: false }, /No permission to write/],
    [{ exists: false, isDir: false, writable: false }, /doesn't exist/],
    [{ isDir: false, writable: false }, /not a folder/],
  ])("that can't be used (%o) says why, and another one starts the scan", async (bad, text) => {
    const { scans, settle, user } = await open([SONY], {
      commands: {
        check_dir: ({ path }) => ({ ...FINE, ...(path === "/dest" ? bad : {}) }),
        "plugin:dialog|open": () => "/photos/New",
      },
    });
    expect((await screen.findByText(text)).textContent).toMatch(/^dest: /);
    await settle();
    expect(scans()).toEqual([]);
    await user.click(await screen.findByRole("button", { name: "Choose another folder" }));
    const dialog = screen.queryByRole("dialog");
    if (dialog) await user.click(within(dialog).getByRole("button", { name: "Choose another folder" }));
    // One known to be bad from the start left the card waiting for a click.
    await waitFor(() => expect(scans()).toEqual(["/media/SONY"]));
  });

  it("says it is being checked", async () => {
    await open([SONY], { commands: { check_dir: () => new Promise(() => {}) } });
    expect(await screen.findAllByText(/Checking\.\.\./)).toBeTruthy();
  });

  it("changed after a scan looks again; a bad one leaves the result", async () => {
    let next = "/bad";
    const { scans, user, backend } = await open([SONY], {
      commands: {
        check_dir: ({ path }) => ({ ...FINE, writable: path !== "/bad" }),
        "plugin:dialog|open": () => next,
      },
    });
    await screen.findByText(/^3 new photos/);
    const change = async () => {
      await user.click(button("Change"));
      await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Choose another folder" }));
    };
    await change();
    expect((await screen.findByText(/No permission to write/)).textContent).toMatch(/^bad: /);
    expect(screen.getByText(/^3 new photos/)).toBeTruthy();
    expect(scans()).toHaveLength(1);
    next = "/good";
    await change();
    await waitFor(() => expect(scans()).toEqual(["/media/SONY", "/media/SONY"]));
    await screen.findByText(/^3 new photos/);
    expect(backend.calls.filter((c) => c.cmd === "session_open").pop()!.args.destDir).toBe("/good");
  });
});

describe("folders", () => {
  it("the last one is offered, a missing one only among the recent, with its error once picked", async () => {
    const { scans, settle, user } = await open([], {
      stored: { settings: { language: "en", detectFaces: false, recentSources: ["/photos/Import", "/photos/Old"] } },
      commands: { check_dir: ({ path }) => ({ ...FINE, exists: path !== "/photos/Old", isDir: path !== "/photos/Old" }) },
    });
    await settle();
    expect(scans()).toEqual([]);
    await user.click(button(/^Old/));
    expect(await screen.findByText("This folder doesn't exist.")).toBeTruthy();
    expect(scans()).toEqual([]);
    await user.click(button(/^Import/));
    await screen.findByText(/^3 new photos/);
    await screen.findByText("Nothing changes in the source folder.");
    expect(scans()).toEqual(["/photos/Import"]);
  });

  it("a scan that fails says so and doesn't loop", async () => {
    const { scans, settle } = await open([SONY], { commands: { scan_source: () => Promise.reject("disk error") } });
    expect(await screen.findByText("The scan failed: disk error")).toBeTruthy();
    await settle();
    expect(scans()).toHaveLength(1);
  });
});

describe("the result", () => {
  const copied = ({ paths }: Record<string, unknown>) =>
    (paths as string[]).map((path) => ({ path, hash: path, copied: { hasArw: true, renamed: false }, meta: null, error: null }));

  it("with everything handled before says so, and shows it in the grid", async () => {
    const { user } = await open([SONY], { commands: { index_media: copied } });
    expect(await screen.findByText("Nothing new: 3 photos here, all copied or rejected before.")).toBeTruthy();
    await user.click(button("Show them in the grid"));
    expect(document.querySelector(".grid-view")).toBeTruthy();
  });

  it("with nothing on the card says so", async () => {
    await open([SONY], { photos: 0 });
    expect(await screen.findByText("No photos or videos here.")).toBeTruthy();
    expect(button("Other folder").className).toContain("main");
  });

  it("lists what is unusual, and the files left out", async () => {
    const { user } = await open([SONY], {
      commands: {
        scan_source: () => ({
          photos: [photo(1), { ...photo(2), arwPath: undefined }, { ...photo(3), jpgPath: undefined }],
          videos: [{ baseName: "C1", path: "/c/C1.MP4", sourceDir: "/c" }],
          unreadable: [{ path: "/c/link", error: "link" }],
        }),
        session_open: () => ({ photos: {}, videos: {}, names: [], otherComputers: 2 }),
      },
    });
    expect(await screen.findByText(/^3 new photos and 1 video from January 1/)).toBeTruthy();
    expect(screen.getByText("2 of 3 photos have a RAW.")).toBeTruthy();
    expect(screen.getByText("1 photo has only a RAW, so no preview.")).toBeTruthy();
    expect(screen.getByText(/^Shared with 2 other computers/)).toBeTruthy();
    await user.click(button("1 file or folder couldn't be read"));
    expect(within(screen.getByRole("dialog")).getByText(/a link, scan the folder/)).toBeTruthy();
  });

  it("Enter starts choosing", async () => {
    const { user } = await open([SONY]);
    await screen.findByText(/^3 new photos/);
    await user.keyboard("{Enter}");
    expect(shownPhoto()).toBe("DSC00001");
  });

  it("has the shoot report in the menu", async () => {
    const { user } = await open([SONY]);
    await screen.findByText(/^3 new photos/);
    await user.click(button("More"));
    await user.click(screen.getByRole("menuitem", { name: /^Shoot report/ }));
    expect(screen.getByRole("dialog", { name: "Shoot report" })).toBeTruthy();
  });
});

describe("another destination while choosing", () => {
  const settings = { recentDests: ["/dest", "/other"] };
  /** Sessions kept per destination, as on the disk; saving takes `save()`. */
  function sessions(save: () => Promise<void> | void = () => {}): BackendOptions["commands"] {
    const photos: Record<string, Record<string, StoredDecision>> = {};
    return {
      session_open: ({ destDir }) => ({ photos: { ...photos[destDir as string] }, videos: {}, names: [], otherComputers: 0 }),
      session_put: async ({ destDir, delta }) => {
        await save();
        const of = (photos[destDir as string] ??= {});
        for (const [hash, d] of Object.entries((delta as SessionDelta).photos)) {
          if (d) of[hash] = d;
          else delete of[hash];
        }
        return null;
      },
    };
  }
  type App = Awaited<ReturnType<typeof openReview>>;
  const change = async ({ user }: App, to: RegExp) => {
    await user.click(step(/^Card/));
    await user.click(button("Change"));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: to }));
  };
  const scans = (app: App) => app.backend.count("scan_source");
  const wait = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)));

  it("asks when kept photos aren't copied; the decisions come back with the old one", async () => {
    const app = await openReview({ settings, commands: sessions() });
    const { user, backend } = app;
    await user.keyboard("aa");
    await change(app, /^other/);
    await waitFor(() => expect(scans(app)).toBe(2));
    const asked = backend.calls.filter((c) => c.cmd === "plugin:dialog|message");
    expect(asked).toHaveLength(1);
    expect(asked[0].args.message).toBe(
      'Kept photos are not copied yet. Your decisions stay with "dest" and come back when you choose it again.',
    );
    await screen.findByText(/^3 new photos/);
    // Nothing kept here: no question.
    await change(app, /^dest/);
    await waitFor(() => expect(scans(app)).toBe(3));
    expect(backend.count("plugin:dialog|message")).toBe(1);
    await user.click(await screen.findByRole("button", { name: "Start choosing" }));
    expect(shownPhoto()).toBe("DSC00003");
    expect(step(/^Done/).textContent).toBe("Done2");
  });

  it("stays when the answer is no", async () => {
    const app = await openReview({ settings, confirms: false, commands: sessions() });
    await app.user.keyboard("a");
    await change(app, /^other/);
    await waitFor(() => expect(app.backend.count("plugin:dialog|message")).toBe(1));
    await wait(50);
    expect(scans(app)).toBe(1);
    expect(app.backend.calls.some((c) => c.cmd === "plugin:store|set" && c.args.value === "/other")).toBe(false);
    await app.user.click(step(/^Choose/));
    expect(shownPhoto()).toBe("DSC00002");
  });

  it("a scan still waiting for a save doesn't start once choosing goes on", async () => {
    let saved = () => {};
    let slow = false;
    const app = await openReview({
      settings,
      commands: sessions(() => (slow ? new Promise<void>((r) => (saved = r)) : undefined)),
    });
    slow = true;
    await app.user.keyboard("a");
    await change(app, /^other/);
    await wait(50);
    await app.user.click(step(/^Choose/));
    slow = false;
    await act(async () => saved());
    await wait(50);
    expect([shownPhoto(), scans(app)]).toEqual(["DSC00002", 1]);
    // The review goes on into its own folder, so that is the one chosen.
    const chosen = app.backend.calls.filter((c) => c.cmd === "plugin:store|set" && c.args.key === "destDir").pop();
    expect(chosen?.args.value).toBe("/dest");
  });

  it("nor does it take over from a copy started meanwhile", async () => {
    let stuck = false;
    const copy = held<unknown>();
    const app = await openReview({
      settings,
      commands: { ...sessions(() => (stuck ? new Promise<void>(() => {}) : undefined)), copy_media: copy.run },
    });
    stuck = true;
    await app.user.keyboard("a");
    await change(app, /^other/);
    await wait(50);
    await app.user.click(step(/^Done/));
    await app.user.keyboard("{Enter}");
    await waitFor(() => expect(app.backend.count("copy_media")).toBe(1), { timeout: 4500 });
    const none = { copied: 0, filesCopied: 0, errors: [], copiedHashes: [], alreadyCopied: [], failed: [] };
    const hashes = ["hash-/card/DSC00001.JPG"];
    await copy.end({ photos: { ...none, copied: 1, filesCopied: 1, copiedHashes: hashes }, videos: none, cancelled: false });
    expect(await screen.findByRole("heading", { name: /^1\sphoto copied$/ })).toBeTruthy();
    expect(app.backend.calls.find((c) => c.cmd === "copy_media")!.args.destDir).toBe("/dest");
    expect(scans(app)).toBe(1);
    // It had time to give up on the save and ask, but nobody wants it now.
    expect(app.backend.count("plugin:dialog|message")).toBe(1);
  }, 10000);

  it("a copy can't start in Done while a new scan waits there", async () => {
    let stuck = false;
    const check = held<DirStatus>();
    const app = await openReview({
      settings,
      commands: {
        ...sessions(() => (stuck ? new Promise<void>(() => {}) : undefined)),
        check_dir: ({ path }) => (path === "/other" ? check.run() : FINE),
      },
    });
    stuck = true;
    await app.user.keyboard("a");
    await change(app, /^other/);
    // Left for Done while the new folder is checked, and scanned from there.
    await app.user.click(step(/^Done/));
    await check.end(FINE);
    await app.user.click(button("More"));
    await app.user.click(screen.getByRole("menuitem", { name: /^Scan/ }));
    await app.user.keyboard("{Enter}");
    await waitFor(() => expect(scans(app)).toBe(2), { timeout: 4500 });
    expect(app.backend.count("copy_media")).toBe(0);
  }, 10000);
});
