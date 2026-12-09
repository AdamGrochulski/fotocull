import { describe, expect, it } from "vitest";
import { formatOffset, nearHours, offsetFor, parseOffset, parseTyped } from "./clock";
import { parseLocal } from "./labels";

const exif = parseLocal("2026-10-13T09:32:14")!;

describe("offsetFor", () => {
  it("rounds a typed minute to whole minutes", () => {
    expect(offsetFor(exif, "10:32")).toBe(3600 - 0);
    expect(offsetFor(exif, "10.33")).toBe(3660);
    expect(offsetFor(exif, "9:20")).toBe(-720);
  });

  it("keeps seconds when they were typed", () => {
    expect(offsetFor(exif, "10:32:00")).toBe(3600 - 14);
  });

  it("picks the day that keeps the offset under 12 h", () => {
    const late = parseLocal("2026-10-13T23:50:00")!;
    expect(offsetFor(late, "00:20")).toBe(30 * 60);
    const early = parseLocal("2026-10-14T00:10:00")!;
    expect(offsetFor(early, "23:40")).toBe(-30 * 60);
  });

  it("takes a day when one is given", () => {
    expect(offsetFor(exif, "2026-10-14 09:32")).toBe(24 * 3600);
    expect(offsetFor(exif, "09:32", "2026-10-12")).toBe(-24 * 3600);
  });

  it("refuses what isn't a time", () => {
    expect(offsetFor(exif, "")).toBeUndefined();
    expect(offsetFor(exif, "25:00")).toBeUndefined();
    expect(parseTyped("ten")).toBeUndefined();
  });
});

describe("nearHours", () => {
  it("suggests whole hours for a camera on winter time", () => {
    expect(nearHours(3600 - 14)).toBe(3600);
    expect(nearHours(-7200 + 240)).toBe(-7200);
    expect(nearHours(3600)).toBeUndefined();
    expect(nearHours(1800)).toBeUndefined();
    expect(nearHours(120)).toBeUndefined();
  });
});

describe("offset text", () => {
  it("writes and reads offsets", () => {
    expect(formatOffset(3600)).toBe("+1:00");
    expect(formatOffset(-330)).toBe("-0:05:30");
    expect(formatOffset(3586)).toBe("+0:59:46");
    expect(parseOffset("+1:00")).toBe(3600);
    expect(parseOffset("-0:30")).toBe(-1800);
    expect(parseOffset("1")).toBe(3600);
    expect(parseOffset("−0:05:30")).toBe(-330);
    expect(parseOffset("1:75")).toBeUndefined();
  });
});
