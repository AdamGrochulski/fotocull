import { describe, expect, it } from "vitest";
import { combo, digitOf, keyLabel, runKeymap, type Binding } from "./keys";

function press(key: string, extra: Partial<KeyboardEvent> = {}) {
  let prevented = false;
  const e = {
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    target: null,
    preventDefault: () => {
      prevented = true;
    },
    ...extra,
  } as unknown as KeyboardEvent;
  return { e, prevented: () => prevented };
}

describe("combo", () => {
  it("names keys the same way whatever the case or modifier", () => {
    expect(combo(press("a").e)).toBe("A");
    expect(combo(press("A").e)).toBe("A");
    expect(combo(press(" ").e)).toBe("Space");
    expect(combo(press("z", { ctrlKey: true }).e)).toBe("Mod+Z");
    expect(combo(press("z", { metaKey: true }).e)).toBe("Mod+Z");
    expect(combo(press("ArrowRight", { shiftKey: true }).e)).toBe("ArrowRight");
    expect(combo(press("+").e)).toBe("+");
  });

  it("names Shift with a top-row digit by the key's place, on any layout", () => {
    expect(combo(press("!", { shiftKey: true, code: "Digit1" }).e)).toBe("Shift+1");
    expect(combo(press("1", { shiftKey: true, code: "Digit1" }).e)).toBe("Shift+1");
    expect(combo(press("=", { shiftKey: true, code: "Digit0" }).e)).toBe("Shift+0");
    expect(combo(press("1", { code: "Digit1" }).e)).toBe("1");
    expect(combo(press("+", { shiftKey: true, code: "Equal" }).e)).toBe("+");
    expect(combo(press("?", { shiftKey: true, code: "Slash" }).e)).toBe("?");
  });
});

describe("digitOf", () => {
  it("reads the digit from the key's place or from what it typed", () => {
    expect(digitOf(press("!", { code: "Digit1" }).e)).toBe(1);
    expect(digitOf(press("7").e)).toBe(7);
    expect(digitOf(press("a", { code: "KeyA" }).e)).toBeUndefined();
  });
});

describe("runKeymap", () => {
  it("runs a binding once and ignores its auto-repeat", () => {
    let n = 0;
    const map: Binding[] = [{ keys: ["A"], run: () => void n++ }];
    expect(runKeymap(map, press("a").e)).toBe(true);
    const held = press("a", { repeat: true });
    expect(runKeymap(map, held.e)).toBe(true);
    expect(held.prevented()).toBe(true);
    expect(n).toBe(1);
  });

  it("repeats bindings that allow it", () => {
    let n = 0;
    const map: Binding[] = [{ keys: ["+"], run: () => void n++, repeat: true }];
    runKeymap(map, press("+").e);
    runKeymap(map, press("+", { repeat: true }).e);
    expect(n).toBe(2);
  });

  it("leaves unbound keys and Ctrl combos alone", () => {
    const map: Binding[] = [{ keys: ["C"], run: () => {} }];
    const copy = press("c", { ctrlKey: true });
    expect(runKeymap(map, copy.e)).toBe(false);
    expect(copy.prevented()).toBe(false);
  });

  it("leaves a key that something handled alone", () => {
    const map: Binding[] = [{ keys: ["A"], run: () => {} }];
    expect(runKeymap(map, press("a", { defaultPrevented: true }).e)).toBe(false);
  });

  it("lets a binding pass the key on", () => {
    const map: Binding[] = [{ keys: ["Space"], run: () => false }];
    const space = press(" ");
    expect(runKeymap(map, space.e)).toBe(false);
    expect(space.prevented()).toBe(false);
  });
});

describe("keyLabel", () => {
  it("writes keys for the legend", () => {
    expect(keyLabel("ArrowLeft")).toBe("←");
    expect(keyLabel("Delete")).toBe("Del");
    expect(keyLabel("Mod+Z")).toMatch(/^(Ctrl\+|⌘)Z$/);
    expect(keyLabel("+")).toBe("+");
    expect(keyLabel("-")).toBe("−");
  });
});
