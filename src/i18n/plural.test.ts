import { describe, expect, it } from "vitest";
import { enPlural, plPlural } from "./plural";

const zdjec = (n: number) => `${n} ${plPlural(n, "zdjęcie", "zdjęcia", "zdjęć")}`;

describe("plPlural", () => {
  it("picks the Polish form", () => {
    expect(zdjec(0)).toBe("0 zdjęć");
    expect(zdjec(1)).toBe("1 zdjęcie");
    expect(zdjec(2)).toBe("2 zdjęcia");
    expect(zdjec(4)).toBe("4 zdjęcia");
    expect(zdjec(5)).toBe("5 zdjęć");
    expect(zdjec(12)).toBe("12 zdjęć");
    expect(zdjec(14)).toBe("14 zdjęć");
    expect(zdjec(21)).toBe("21 zdjęć");
    expect(zdjec(22)).toBe("22 zdjęcia");
    expect(zdjec(112)).toBe("112 zdjęć");
    expect(zdjec(123)).toBe("123 zdjęcia");
  });
});

describe("enPlural", () => {
  it("picks the English form", () => {
    expect(enPlural(1, "photo", "photos")).toBe("photo");
    expect(enPlural(0, "photo", "photos")).toBe("photos");
  });
});
