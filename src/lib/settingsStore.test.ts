import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  RECENT_MAX,
  formatBytes,
  normalizeSettings,
  withRecent,
} from "./settingsStore";

describe("normalizeSettings", () => {
  it("gives defaults for nothing", () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings("junk")).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps valid values and replaces invalid ones", () => {
    const s = normalizeSettings({
      language: "pl",
      arrowKeys: "sideways",
      defaultArw: "yes",
      burstGapSec: 60,
      recentSources: ["/a", 3, "", "/b"],
      view: { gridStack: false, histogram: 1 },
    });
    expect(s.language).toBe("pl");
    expect(s.arrowKeys).toBe("decide");
    expect(s.defaultArw).toBe(false);
    expect(s.burstGapSec).toBe(10);
    expect(s.recentSources).toEqual(["/a", "/b"]);
    expect(s.view).toEqual({ ...DEFAULT_SETTINGS.view, gridStack: false });
  });

  it("gives an old file the new keys, whatever its arrowKeys say", () => {
    const old = normalizeSettings({ version: 1, arrowKeys: "navigate" });
    expect(old.keyStyle).toBe("upDown");
    expect(old.arrowKeys).toBe("navigate");
    expect(normalizeSettings({ keyStyle: "classic" }).keyStyle).toBe("classic");
    expect(normalizeSettings({ keyStyle: 3 }).keyStyle).toBe("upDown");
  });

  it("keeps the face threshold a whole number in range", () => {
    expect(normalizeSettings({ groupFaces: 5.6 }).groupFaces).toBe(6);
    expect(normalizeSettings({ groupFaces: 0 }).groupFaces).toBe(2);
    expect(normalizeSettings({ groupFaces: "many" }).groupFaces).toBe(DEFAULT_SETTINGS.groupFaces);
    expect(normalizeSettings({ detectFaces: false }).detectFaces).toBe(false);
  });
});

describe("withRecent", () => {
  it("moves a path to the front and caps the list", () => {
    expect(withRecent(["/a", "/b"], "/b")).toEqual(["/b", "/a"]);
    const many = ["/1", "/2", "/3", "/4", "/5"];
    expect(withRecent(many, "/new")).toHaveLength(RECENT_MAX);
    expect(withRecent(many, "/new")[0]).toBe("/new");
  });
});

describe("formatBytes", () => {
  it("reads like a file manager", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(320 * 1024 * 1024)).toBe("320 MB");
    expect(formatBytes(1.5 * 1024 ** 3)).toBe("1.5 GB");
  });
});
