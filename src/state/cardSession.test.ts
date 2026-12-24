import { describe, expect, it } from "vitest";
import type { Card } from "../lib/cards";
import type { DirStatus } from "../types/fs";
import type { Phase } from "./appStore";
import { autoCard, cardOf, cardsChanged, isGone, isSettling, newCardSession, scanBegan } from "./cardSession";
import { NO_FOLDERS, type Folders } from "./folderChoice";

const A: Card = { id: "a", path: "/m/A", label: "A" };
const B: Card = { id: "b", path: "/m/B", label: null };
const ok: DirStatus = { exists: true, isDir: true, readable: true, writable: true, overlaps: false };
const dest = (status: DirStatus | null): Folders => ({ ...NO_FOLDERS, dest: { path: "/dest", status } });
const setup = { phase: "setup" as Phase, folders: dest(ok), busy: false };

describe("autoCard", () => {
  it("is the only card, not seen yet, with a destination that can work", () => {
    const s = newCardSession();
    expect(autoCard(s, null, setup)).toBeNull();
    expect(autoCard(s, [], setup)).toBeNull();
    expect(autoCard(s, [A, B], setup)).toBeNull();
    expect(autoCard(s, [A], setup)).toBe(A);
    expect(autoCard(s, [A], { ...setup, busy: true })).toBeNull();
    expect(autoCard(s, [A], { ...setup, folders: NO_FOLDERS })).toBeNull();
    expect(autoCard(s, [A], { ...setup, folders: dest(null) })).toBe(A);
    expect(autoCard(s, [A], { ...setup, folders: dest({ ...ok, writable: false }) })).toBeNull();
    expect(autoCard(s, [A], { ...setup, folders: dest({ ...ok, overlaps: true }) })).toBe(A);
    for (const phase of ["scanning", "scanned", "review", "summary"] as const) {
      expect(autoCard(s, [A], { ...setup, phase })).toBeNull();
    }
    s.seen.add("a");
    expect(autoCard(s, [A], setup)).toBeNull();
  });
});

describe("cardOf", () => {
  it("finds the card a folder is on", () => {
    expect(cardOf("/m/A/DCIM", [B, A])).toBe(A);
    expect(cardOf("/m/AB", [A])).toBeNull();
    expect(cardOf(null, [A])).toBeNull();
    const e = { id: "e", path: "E:\\", label: null };
    expect(cardOf("E:\\DCIM", [e])).toBe(e);
    expect(cardOf("E:\\", [e])).toBe(e);
  });
});

describe("a card taken out", () => {
  const during = { phase: "scanning" as Phase, source: "/m/A", failed: false };

  it("stops the scan once, and is new when it comes back", () => {
    const s = newCardSession();
    scanBegan(s, 1, "/m/A", [A]);
    expect(cardsChanged(s, [A, B], during)).toBeNull();
    expect(cardsChanged(s, [B], during)).toBe("cancel");
    expect(cardsChanged(s, [], during)).toBeNull();
    expect(cardsChanged(s, [], { ...during, phase: "setup" })).toBeNull();
    expect(s.cut).toBe(true);
    expect(autoCard(s, [A], setup)).toBe(A);
  });

  it("just before the end: the half result is held, then dropped", () => {
    const s = newCardSession();
    scanBegan(s, 2, "/m/A", [A]);
    expect(isSettling(s, true)).toBe(true);
    expect(isSettling(s, false)).toBe(false);
    expect(cardsChanged(s, [], { phase: "scanned", source: "/m/A", failed: true })).toBe("drop");
    expect(isSettling(s, true)).toBe(false);
  });

  it("with everything read, or with bad files on a card still there, the result stays", () => {
    for (const [cards, failed] of [[[], false], [[A], true]] as const) {
      const s = newCardSession();
      scanBegan(s, 3, "/m/A", [A]);
      expect(cardsChanged(s, [...cards], { phase: "scanned", source: "/m/A", failed })).toBeNull();
      expect(s.cut).toBe(false);
      expect(isGone(s, [...cards])).toBe(cards.length === 0);
      // Later on it is only gone.
      expect(cardsChanged(s, [], { phase: "scanned", source: "/m/A", failed })).toBeNull();
      expect(isGone(s, [])).toBe(true);
    }
  });

  it("another card at the same path is not the one scanned", () => {
    const s = newCardSession();
    scanBegan(s, 4, "/m/A", [A]);
    expect(cardsChanged(s, [{ ...A, id: "other" }], during)).toBe("cancel");
  });
});

it("a card that stays never starts twice, whatever else comes and goes", () => {
  // Every order of B there or not, over eight looks at the reader.
  for (let bits = 0; bits < 256; bits++) {
    const s = newCardSession();
    scanBegan(s, 5, A.path, [A]);
    cardsChanged(s, [A], { phase: "scanned", source: A.path, failed: false });
    for (let look = 0; look < 8; look++) {
      const cards = bits & (1 << look) ? [A, B] : [A];
      cardsChanged(s, cards, { phase: "setup", source: A.path, failed: false });
      expect(autoCard(s, cards, setup)).toBeNull();
    }
  }
});

it("a scan begun before the cards are known finds its card later", () => {
  const s = newCardSession();
  scanBegan(s, 6, "/m/A", null);
  expect(s.scanned).toBeUndefined();
  cardsChanged(s, [A], { phase: "scanning", source: "/m/A", failed: false });
  expect(s.scanned).toBe(A);
  // "Scan again" of the same card keeps it, a folder doesn't.
  scanBegan(s, 7, "/m/A", null);
  expect(s.scanned).toBe(A);
  scanBegan(s, 8, "/photos", null);
  expect(s.scanned).toBeUndefined();
});
