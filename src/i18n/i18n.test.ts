import { describe, expect, it } from "vitest";
import { dicts, resolveLang } from "./index";

/** Every plain text in a dictionary, with its path. */
function texts(node: unknown, path = ""): [string, string][] {
  if (typeof node === "string") return [[path, node]];
  if (node && typeof node === "object") {
    return Object.entries(node).flatMap(([k, v]) => texts(v, path ? `${path}.${k}` : k));
  }
  return [];
}

describe("resolveLang", () => {
  it("follows the system when set to auto", () => {
    expect(resolveLang("auto", "pl-PL")).toBe("pl");
    expect(resolveLang("auto", "pl")).toBe("pl");
    expect(resolveLang("auto", "en-GB")).toBe("en");
    expect(resolveLang("auto", "de-DE")).toBe("en");
    expect(resolveLang("pl", "en-US")).toBe("pl");
    expect(resolveLang("en", "pl-PL")).toBe("en");
  });
});

describe("dictionaries", () => {
  it("use plain hyphens and dots, never long dashes", () => {
    for (const lang of ["en", "pl"] as const) {
      for (const [path, text] of texts(dicts[lang])) {
        expect(text, `${lang}.${path}`).not.toMatch(/[—–…]/);
      }
    }
  });

  it("have no empty texts", () => {
    for (const lang of ["en", "pl"] as const) {
      for (const [path, text] of texts(dicts[lang])) {
        expect(text.trim(), `${lang}.${path}`).not.toBe("");
      }
    }
  });
});
