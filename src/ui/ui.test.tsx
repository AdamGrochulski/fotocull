// @vitest-environment jsdom
import "../test/app";
import { createRef, useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsProvider } from "../state/settings";
import { mockBackend } from "../test/backend";
import { Button, IconButton } from "./Button";
import { Dialog } from "./Dialog";
import { Field } from "./Field";
import { Menu, menuStep, type MenuItem } from "./Menu";
import { PhotoRows, type PhotoRowsHandle } from "./PhotoRows";
import { Segmented } from "./Segmented";
import { Switch } from "./Switch";

const user = userEvent.setup();

/** With the settings: they hold the language. */
async function show(ui: React.ReactElement) {
  const view = render(<SettingsProvider>{ui}</SettingsProvider>);
  await waitFor(() => expect(view.container.firstChild).toBeTruthy());
  return view;
}
beforeEach(() => void mockBackend());

describe("Button", () => {
  it("draws its key and leaves it out of the name", async () => {
    await show(<Button variant="keep" keys="ArrowUp" pressed>Keep</Button>);
    const b = screen.getByRole("button", { name: "Keep" });
    expect(b.querySelector("kbd svg")).toBeTruthy();
    expect(b.getAttribute("aria-pressed")).toBe("true");
    expect(b.getAttribute("type")).toBe("button");
  });

  it("with an icon only, says its name and key on hover", async () => {
    await show(<IconButton icon="grid" label="Grid" keys="G" />);
    expect(screen.getByRole("button", { name: "Grid" }).title).toBe("Grid (G)");
  });
});

describe("Switch, Segmented, Field", () => {
  it("tell the new value", async () => {
    const on = vi.fn();
    const pick = vi.fn();
    await show(
      <>
        <Switch checked={false} onChange={on}>RAW</Switch>
        <Segmented label="Show" value="a" onChange={pick} options={[{ value: "a", label: "All" }, { value: "b", label: "Kept", count: 3 }]} />
      </>,
    );
    await user.click(screen.getByRole("switch", { name: "RAW" }));
    expect(on).toHaveBeenCalledWith(true);
    expect(screen.getByRole("button", { name: "All" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByRole("button", { name: /^Kept/ }));
    expect(pick).toHaveBeenCalledWith("b");
  });

  it("ties the label and the error to the field", async () => {
    await show(<Field label="Name" error="Taken" value="x" onChange={() => {}} />);
    const input = screen.getByLabelText("Name");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(input.getAttribute("aria-describedby")!)?.textContent).toBe("Taken");
  });
});

describe("menuStep", () => {
  it("goes round, to the ends, and nowhere for other keys", () => {
    expect(menuStep("ArrowDown", 2, 3)).toBe(0);
    expect(menuStep("ArrowUp", 0, 3)).toBe(2);
    expect(menuStep("ArrowUp", -1, 3)).toBe(2);
    expect(menuStep("ArrowDown", -1, 3)).toBe(0);
    expect(menuStep("Home", 2, 3)).toBe(0);
    expect(menuStep("End", 0, 3)).toBe(2);
    expect(menuStep("a", 0, 3)).toBeUndefined();
    expect(menuStep("ArrowDown", -1, 0)).toBeUndefined();
  });
});

describe("Menu", () => {
  const run = { compare: vi.fn(), histogram: vi.fn(), off: vi.fn() };
  const items: MenuItem[] = [
    { id: "c", label: "Compare", keys: "C", onSelect: run.compare },
    { id: "h", label: "Histogram", keys: "H", checked: true, onSelect: run.histogram },
    { id: "x", label: "Off", keys: "X", disabled: true, onSelect: run.off },
  ];
  const trigger = () => screen.getByRole("button", { name: "More" });
  beforeEach(async () => {
    Object.values(run).forEach((f) => f.mockClear());
    await show(<><Menu label="More" items={items} /><button>Next</button></>);
  });

  it("opens on its first item, moves, chooses and gives the focus back", async () => {
    act(() => trigger().focus());
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: /^Compare/ }));
    await user.keyboard("{ArrowDown}");
    const toggle = screen.getByRole("menuitemcheckbox", { name: /^Histogram/ });
    expect(document.activeElement).toBe(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    await user.keyboard("{Enter}");
    expect(run.histogram).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it("Esc, Tab and a press outside close it", async () => {
    await user.click(trigger());
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger());
    await user.click(trigger());
    await user.tab();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(screen.getByText("Next"));
    await user.click(trigger());
    await user.click(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("takes the keys it shows, keeps the rest from the page", async () => {
    const page = vi.fn();
    const onKey = (e: KeyboardEvent) => !e.defaultPrevented && page(e.key);
    window.addEventListener("keydown", onKey);
    await user.click(trigger());
    await user.keyboard("ax");
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(run.off).not.toHaveBeenCalled();
    await user.keyboard("c");
    expect(run.compare).toHaveBeenCalledTimes(1);
    expect(page).not.toHaveBeenCalled();
    window.removeEventListener("keydown", onKey);
  });

  it("a held Enter chooses nothing, a disabled item neither", async () => {
    await user.click(trigger());
    fireEvent.keyDown(document.activeElement!, { key: "Enter", repeat: true });
    await user.click(screen.getByRole("menuitem", { name: /^Off/ }));
    expect(run.compare).not.toHaveBeenCalled();
    expect(run.off).not.toHaveBeenCalled();
  });
});

describe("Dialog", () => {
  function Demo() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button onClick={() => setOpen(true)}>Open</button>
        {open && <Dialog title="Settings" onClose={() => setOpen(false)} actions={<button>Save</button>}>Body</Dialog>}
      </>
    );
  }

  it("closes with the cross and Esc, back to the button", async () => {
    await show(<Demo />);
    const opener = screen.getByText("Open");
    for (const close of [() => user.click(screen.getByRole("button", { name: "Close" })), () => user.keyboard("{Escape}")]) {
      await user.click(opener);
      expect(screen.getByRole("dialog", { name: "Settings" }).textContent).toContain("Body");
      await close();
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(document.activeElement).toBe(opener);
    }
  });
});

describe("PhotoRows", () => {
  const many = Array.from({ length: 6000 }, (_, i) => i);
  const draw = (sections: { key: string; head?: string; items: number[] }[], extra = {}) => {
    const ref = createRef<PhotoRowsHandle>();
    const view = render(
      <PhotoRows
        ref={ref}
        label="Photos"
        sections={sections}
        itemKey={(i) => i}
        ratio={ratio}
        renderItem={(i, pos) => <span data-pos={pos}>{i}</span>}
        empty={<p>None</p>}
        {...extra}
      />,
    );
    return { ref, view };
  };
  const ratio = () => 1.5;

  it("draws only the rows near the screen", () => {
    const onVisible = vi.fn();
    draw([{ key: "a", head: "Morning", items: many }], { onVisible });
    const tiles = screen.getAllByRole("listitem");
    expect(tiles.length).toBeGreaterThan(10);
    expect(tiles.length).toBeLessThan(120);
    expect(tiles[0].getAttribute("aria-setsize")).toBe("6000");
    expect(screen.getByText("Morning")).toBeTruthy();
    expect(onVisible.mock.calls[0][0][0]).toBe(0);
  });

  it("moves within the photos and keeps to the column", () => {
    // Five to a row, then a row of one.
    const { ref } = draw([{ key: "a", items: many.slice(0, 5) }, { key: "b", items: [10] }, { key: "c", items: many.slice(20, 25) }]);
    const { move } = ref.current!;
    expect(move(0, "left")).toBe(0);
    expect(move(10, "right")).toBe(10);
    expect(move(3, "first")).toBe(0);
    expect(move(3, "last")).toBe(10);
    expect(move(3, "down")).toBe(5);
    expect(move(5, "down")).toBe(9);
    expect(move(9, "pageUp")).toBe(3);
  });

  describe("with a real size", () => {
    // jsdom has none: 1000 x 700, scrolled as told.
    beforeEach(() => {
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1020);
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(700);
    });
    afterEach(() => void vi.restoreAllMocks());
    const scroller = () => document.querySelector(".ui-rows")!;
    const topOf = (pos: number) => parseFloat(document.querySelector(`[data-pos="${pos}"]`)!.parentElement!.style.top);
    const inSight = (pos: number) => {
      fireEvent.scroll(scroller()); // jsdom sends none for a new scrollTop
      return topOf(pos) >= scroller().scrollTop && topOf(pos) + 128 <= scroller().scrollTop + 700;
    };
    const sections = [{ key: "a", items: many }];

    it("starts in the middle, or where it was left if that photo is in sight there", () => {
      const place = { current: null as number | null };
      draw(sections, { place, startAt: 3000 });
      const middle = scroller().scrollTop;
      expect(inSight(3000)).toBe(true);
      expect(middle).toBeGreaterThan(10_000);
      scroller().scrollTop = middle + 100;
      fireEvent.scroll(scroller());
      expect(place.current).toBe(middle + 100);
      cleanup();
      draw(sections, { place, startAt: 3000 });
      expect(scroller().scrollTop).toBe(middle + 100);
      cleanup();
      draw(sections, { place, startAt: 0 });
      expect(scroller().scrollTop).toBe(0);
    });

    it("keeps the current photo in sight when proportions arrive", () => {
      const rows = (r: number, current: number) => (
        <PhotoRows label="Photos" sections={sections} itemKey={(i) => i} ratio={r === 1.5 ? ratio : () => r}
          renderItem={(_, pos) => <span data-pos={pos} />} startAt={3000} current={current} />
      );
      const { rerender } = render(rows(1.5, 3000));
      fireEvent.scroll(scroller());
      rerender(rows(2 / 3, 3000));
      expect(inSight(3000)).toBe(true);
      // One far from the screen doesn't pull the view to it.
      fireEvent.scroll(scroller());
      rerender(rows(2 / 3, 10));
      const before = scroller().scrollTop;
      rerender(rows(1, 10));
      expect(scroller().scrollTop).toBeGreaterThan(before / 3);
    });
  });

  it("shows what stands for nothing", () => {
    const { ref } = draw([]);
    expect(screen.getByText("None")).toBeTruthy();
    expect(ref.current!.move(0, "down")).toBe(0);
    expect(() => ref.current!.scrollTo(5)).not.toThrow();
  });
});
