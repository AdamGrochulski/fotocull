// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { openApp } from "../test/app";

describe("the settings", () => {
  const openSettings = (user: UserEvent) => user.keyboard("{Control>},{/Control}");
  const tab = (name: string) => screen.getByRole("tab", { name });
  const shown = () => screen.getByRole("tabpanel");

  it("are tabs that the arrows go through, open where they were left", async () => {
    const { user } = await openApp();
    await openSettings(user);
    await user.click(tab("General"));
    expect(document.activeElement).toBe(tab("General"));
    expect(shown().getAttribute("aria-labelledby")).toBe(tab("General").id);
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(tab("About"));
    expect(within(shown()).getByRole("img", { name: "fotocull" })).toBeTruthy();
    await user.keyboard("{Home}{ArrowDown}");
    expect(tab("Choosing").getAttribute("aria-selected")).toBe("true");
    expect(screen.getAllByRole("tab").filter((t) => t.tabIndex === 0)).toEqual([tab("Choosing")]);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await openSettings(user);
    expect(document.activeElement).toBe(tab("Choosing"));
  });

  it("a number can be typed digit by digit and stays in range", async () => {
    const { user } = await openApp({ settings: { detectFaces: true } });
    await openSettings(user);
    await user.click(tab("Choosing"));
    const field = screen.getByLabelText<HTMLInputElement>("Suggest Group from");
    await user.clear(field);
    await user.type(field, "12");
    expect(field.value).toBe("12");
    await user.type(field, "0");
    await user.tab();
    expect(field.value).toBe("12");
    // It is about the faces, so it goes with them.
    await user.click(screen.getByRole("switch", { name: "Look for faces" }));
    expect(field.disabled).toBe(true);
  });
});
