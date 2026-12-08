import { describe, expect, it } from "vitest";
import {
  DEFAULT_PATTERN,
  categoryFileName,
  exportSettings,
  fileStem,
  numberWidth,
  patternNumbers,
  surnames,
  toAscii,
} from "./naming";

describe("surnames", () => {
  it("takes the last word of each speaker", () => {
    expect(surnames("Jan Kowalski")).toBe("Kowalski");
    expect(surnames("dr hab. Anna Nowak-Kowalska")).toBe("Nowak-Kowalska");
    expect(surnames("Jan Kowalski (Google)")).toBe("Kowalski");
    expect(surnames("Jan Kowalski i Anna Nowak")).toBe("Kowalski_Nowak");
    expect(surnames("Jan Kowalski, Anna Nowak & Piotr Wiśniewski")).toBe("Kowalski_Nowak_Wiśniewski");
    expect(surnames("  ")).toBe("");
  });
});

describe("categoryFileName", () => {
  it("is the surname for a lecture, the name otherwise, unless typed", () => {
    expect(categoryFileName({ kind: "lecture", name: "Jan Kowalski", speaker: "Jan Kowalski", order: 1 })).toBe("Kowalski");
    expect(categoryFileName({ kind: "lecture", name: "Otwarcie", order: 1 })).toBe("Otwarcie");
    expect(categoryFileName({ kind: "partners", name: "Partnerzy", order: 0 })).toBe("Partnerzy");
    expect(categoryFileName({ kind: "lecture", name: "x", speaker: "Jan Kowalski", fileName: " JK ", order: 1 })).toBe("JK");
  });
});

describe("fileStem", () => {
  const parts = { name: "Wiśniewski", nr: 7, width: 3, date: "2026-10-13", orig: "DSC01234" };

  it("fills the pattern", () => {
    expect(fileStem(DEFAULT_PATTERN, parts, false)).toBe("Wiśniewski_007");
    expect(fileStem("{date} {name} {nr}", parts, false)).toBe("2026-10-13 Wiśniewski 007");
    expect(fileStem("{orig}", parts, false)).toBe("DSC01234");
  });

  it("makes plain names on request", () => {
    expect(fileStem(DEFAULT_PATTERN, parts, true)).toBe("Wisniewski_007");
    expect(fileStem("{name} {nr}", { ...parts, name: "Przerwy kawowe" }, true)).toBe("Przerwy-kawowe-007");
    expect(toAscii("Łódź, Gdańsk, Straße")).toBe("Lodz, Gdansk, Strasse");
  });

  it("never leaves the folder or an empty name", () => {
    expect(fileStem("{name}_{nr}", { ...parts, name: "../a/b" }, false)).toBe("-a-b_007");
    expect(fileStem("{date}", { ...parts, date: undefined }, false)).toBe("007");
  });

  it("widens the number for big categories", () => {
    expect(numberWidth(12)).toBe(3);
    expect(numberWidth(1200)).toBe(4);
    expect(fileStem(DEFAULT_PATTERN, { ...parts, nr: 12, width: 4 }, false)).toBe("Wiśniewski_0012");
  });
});

describe("exportSettings", () => {
  it("defaults to both versions, the default pattern and plain names", () => {
    expect(exportSettings({})).toEqual({ pattern: DEFAULT_PATTERN, ascii: true, web: true, full: true });
    expect(exportSettings({ exportPattern: "  ", exportWeb: false })).toMatchObject({ pattern: DEFAULT_PATTERN, web: false });
  });

  it("knows a pattern that numbers", () => {
    expect(patternNumbers("{name}_{nr}")).toBe(true);
    expect(patternNumbers("{orig}")).toBe(true);
    expect(patternNumbers("{name}")).toBe(false);
  });
});
