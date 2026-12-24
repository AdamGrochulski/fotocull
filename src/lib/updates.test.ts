import { describe, expect, it, vi } from "vitest";
import type { Update } from "@tauri-apps/plugin-updater";
import { installUpdate } from "./updates";

const log: string[] = [];
vi.mock("@tauri-apps/plugin-updater", () => ({ check: vi.fn() }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: async () => void log.push("relaunch") }));

const update = {
  download: async () => void log.push("download"),
  install: async () => void log.push("install"),
} as unknown as Update;

describe("installUpdate", () => {
  it("asks before anything restarts the app", async () => {
    const ask = (yes: boolean) => async () => (log.push("ask"), yes);
    expect(await installUpdate(update, () => {}, ask(false))).toBe(false);
    expect(log.splice(0)).toEqual(["download", "ask"]);
    expect(await installUpdate(update, () => {}, ask(true))).toBe(true);
    expect(log).toEqual(["download", "ask", "install", "relaunch"]);
  });
});
