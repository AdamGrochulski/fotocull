import { StrictMode, type ReactElement } from "react";
import { cleanup, configure, render, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, expect } from "vitest";
import App from "../App";
import { openShellDialog } from "../shell/dialogs";
import { forgetPreviews } from "../lib/previews";
import { SettingsProvider } from "../state/settings";
import { closeEventDialog } from "../state/eventDialog";
import { mockBackend, unknownCommands, type BackendOptions } from "./backend";

// Import this file from tests that start with `@vitest-environment jsdom`.

configure({ asyncUtilTimeout: 5000 }); // a busy CI runner

// What jsdom lacks and the app needs.

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  ResizeObserver: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
});
Element.prototype.scrollIntoView = () => {};
HTMLCanvasElement.prototype.getContext = () => null;

// Modal dialogs as browsers have them: the focus moves in, Esc closes, and
// closing gives the focus back. Keeping Tab inside is left to real browsers.
const openedFrom = new WeakMap<HTMLDialogElement, Element | null>();
HTMLDialogElement.prototype.showModal = function () {
  if (this.open) throw new DOMException("Already open", "InvalidStateError");
  openedFrom.set(this, document.activeElement);
  this.setAttribute("open", "");
  this.querySelector<HTMLElement>("button:enabled, input:enabled, select:enabled, textarea:enabled")?.focus();
};
HTMLDialogElement.prototype.close = function () {
  if (!this.open) return;
  this.removeAttribute("open");
  if (this.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  (openedFrom.get(this) as HTMLElement | null)?.focus?.();
  queueMicrotask(() => this.dispatchEvent(new Event("close")));
};
window.addEventListener("keydown", (e) => {
  // After every listener has seen the key, like a browser's own action.
  queueMicrotask(() => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].pop()?.close();
  });
});

afterEach(() => {
  cleanup();
  closeEventDialog();
  forgetPreviews();
  openShellDialog(null);
  // The backend stays for what the app still sends while it goes away; the
  // next test replaces it.
  expect(unknownCommands(), "commands without a mock").toEqual([]);
});

/** One part of the app alone, with the settings, which hold the language. */
export async function show(ui: ReactElement) {
  const view = render(<SettingsProvider>{ui}</SettingsProvider>);
  await waitFor(() => expect(view.container.firstChild).toBeTruthy());
  return view;
}

/** The app on its first step, both folders remembered and no card connected. */
export async function openApp(options?: BackendOptions) {
  const backend = mockBackend(options);
  const user = userEvent.setup();
  render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  await screen.findByRole("heading", { name: "Connect a card or choose a folder" });
  return { backend, user };
}

/** Scan the last folder, up to its result. */
export async function scanFolder(user: UserEvent) {
  await user.click(await screen.findByRole("button", { name: /^card/ }));
  await screen.findByRole("button", { name: "Start choosing" });
}

/** The app reviewing its first photo. */
export async function openReview(options?: BackendOptions) {
  const app = await openApp(options);
  await scanFolder(app.user);
  await app.user.click(screen.getByRole("button", { name: "Start choosing" }));
  await screen.findByText("DSC00001", { selector: ".bar__name .name" });
  return app;
}

/** Name of the photo in the single view, if that is what is shown. */
export function shownPhoto(): string | undefined {
  return document.querySelector(".bar__name .name")?.textContent ?? undefined;
}
