import { describe, expect, it } from "vitest";
import { matching, sanitizeName } from "./names";

// Same cases as the Rust tests in src-tauri/src/names.rs: the preview shown
// while typing must match the name the backend really saves.
describe("sanitizeName", () => {
  it("keeps ordinary names", () => {
    expect(sanitizeName("Hackathon 2026")).toBe("Hackathon 2026");
    expect(sanitizeName("  spaced   out  ")).toBe("spaced out");
    expect(sanitizeName("Zażółć gęślą")).toBe("Zażółć gęślą");
  });

  it("turns separators and Windows characters into dashes", () => {
    expect(sanitizeName("Spotkanie 14/10")).toBe("Spotkanie 14-10");
    expect(sanitizeName("start 18:00")).toBe("start 18-00");
    expect(sanitizeName("a\\b*c?d")).toBe("a-b-c-d");
  });

  it("can't escape the folder", () => {
    expect(sanitizeName("../../evil")).toBe("-..-evil");
    expect(sanitizeName("/etc/passwd")).toBe("-etc-passwd");
    expect(sanitizeName("C:\\Users\\x")).toBe("C--Users-x");
    expect(sanitizeName("..")).toBe("");
    expect(sanitizeName(".")).toBe("");
  });

  it("returns empty when nothing usable is left", () => {
    expect(sanitizeName("")).toBe("");
    expect(sanitizeName("   ")).toBe("");
    expect(sanitizeName("...")).toBe("");
  });

  it("drops leading and trailing dots", () => {
    expect(sanitizeName("name.")).toBe("name");
    expect(sanitizeName(".hidden")).toBe("hidden");
  });

  it("suffixes reserved device names", () => {
    expect(sanitizeName("con")).toBe("con_");
    expect(sanitizeName("COM1")).toBe("COM1_");
    expect(sanitizeName("nul.txt")).toBe("nul_.txt");
    expect(sanitizeName("COM0")).toBe("COM0");
    expect(sanitizeName("console")).toBe("console");
  });

  it("caps long names", () => {
    expect(Array.from(sanitizeName("x".repeat(300))).length).toBe(100);
  });
});

it("matching: names that begin like the typed one, six at most", () => {
  expect(matching("k", ["Kasia", "kot", "Ania", "K"])).toEqual(["Kasia", "kot"]);
  expect(matching(" ", ["Kasia"])).toEqual([]);
  expect(matching("a", ["a1", "a2", "a3", "a4", "a5", "a6", "a7"])).toHaveLength(6);
});
