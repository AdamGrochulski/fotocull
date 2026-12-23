// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { Category } from "../lib/event";
import { openReview } from "../test/app";
import type { BackendOptions } from "../test/backend";

const event: BackendOptions["event"] = {
  event: { template: "bigEvent", agenda: true, date: "2026-01-01" },
  categories: {
    one: { kind: "custom", name: "One", order: 1 },
    two: { kind: "custom", name: "Two", order: 2 },
  },
};
const dialog = () => within(screen.getByRole("dialog", { name: "Event" }));
const names = () => dialog().getAllByRole<HTMLInputElement>("textbox", { name: /^Name, also/ }).map((i) => i.value);
const pasted = (n: number) =>
  Array.from({ length: n }, (_, i) => {
    const min = 480 + i * 10;
    return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")} Speaker ${i}`;
  }).join("\n");

async function openEvent(options?: BackendOptions) {
  const app = await openReview({ event, ...options });
  await app.user.keyboard("e");
  return app;
}
const tab = (user: UserEvent, name: string) => user.click(dialog().getByRole("button", { name }));

describe("the event window", () => {
  it("has no export any more", async () => {
    await openEvent();
    const tabs = dialog().getByRole("group", { name: "Event" });
    expect([...tabs.querySelectorAll("button")].map((b) => b.textContent)).toEqual([
      "Categories",
      "Agenda",
      "Camera clocks",
      "Summary",
    ]);
  });

  it("renames, moves and deletes categories", async () => {
    const { user } = await openEvent();
    expect(names().slice(0, 2)).toEqual(["One", "Two"]);
    await user.click(dialog().getAllByRole("button", { name: "Move down" })[0]);
    expect(names().slice(0, 2)).toEqual(["Two", "One"]);
    const first = dialog().getAllByRole("textbox", { name: /^Name, also/ })[0];
    await user.clear(first);
    await user.type(first, "Stage{Enter}");
    expect(names()[0]).toBe("Stage");
    await user.type(first, "x{Escape}");
    expect(names()[0]).toBe("Stage");
    expect(screen.getByRole("dialog", { name: "Event" })).toBeTruthy();
    const before = names().length;
    await user.click(dialog().getAllByRole("button", { name: /^Delete the category/ })[0]);
    await waitFor(() => expect(names()).toHaveLength(before - 1));
    // The next one's button has the focus.
    expect(document.activeElement).toBe(dialog().getAllByRole("button", { name: /^Delete the category/ })[0]);
  });

  it("a press outside saves the field being typed in", async () => {
    const { backend, user } = await openEvent();
    const field = dialog().getAllByRole("textbox", { name: /^Name, also/ })[0];
    await user.clear(field);
    await user.type(field, "Stage");
    const saved = backend.count("event_put");
    fireEvent.mouseDown(screen.getByRole("dialog", { name: "Event" }), { clientX: 500, clientY: 500 });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(backend.count("event_put")).toBeGreaterThan(saved));
    expect(JSON.stringify(backend.calls.filter((c) => c.cmd === "event_put").pop()!.args)).toContain("Stage");
  });

  it("turns an agenda of 60 talks into categories", async () => {
    const { user } = await openEvent();
    await tab(user, "Agenda");
    fireEvent.change(dialog().getByRole("textbox", { name: "Agenda" }), { target: { value: pasted(60) } });
    expect(dialog().getAllByRole("combobox")).toHaveLength(60);
    await user.selectOptions(dialog().getAllByRole("combobox")[0], "break");
    await user.click(dialog().getByRole("button", { name: "Save 59 talks" }));
    expect(names()).toContain("Speaker 59");
    expect(names()).not.toContain("Speaker 0");
  });

  it("sets the clock of a camera, and won't take nonsense", async () => {
    const { backend, user } = await openEvent();
    await tab(user, "Camera clocks");
    const offset = dialog().getByRole<HTMLInputElement>("textbox", { name: /ILCE-6000/ });
    await user.type(offset, "abc{Enter}");
    expect(offset.value).toBe("");
    await user.type(offset, "+1:00{Enter}");
    await waitFor(() => expect(backend.count("event_put")).toBeGreaterThan(0));
    expect(offset.value).toMatch(/^\+1:00/);
  });

  it("gives the summary as text", async () => {
    const talk: Category = { kind: "lecture", name: "Ada", start: "10:00", end: "11:00", order: 1 };
    const { user } = await openEvent({ event: { ...event, categories: { talk } } });
    await tab(user, "Summary");
    expect(await dialog().findByText(/Ada/)).toBeTruthy();
    expect(dialog().getByRole<HTMLButtonElement>("button", { name: "Copy text" }).disabled).toBe(false);
  });
});
