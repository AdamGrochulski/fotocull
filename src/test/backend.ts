import { mockConvertFileSrc, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type { EventView } from "../lib/event";
import type { ExportReport } from "../lib/export";
import type { IndexResult } from "../lib/index";
import type { PreviewRequest, PreviewResult } from "../lib/previews";
import type { ScanResult } from "../lib/scan";
import type { SessionView } from "../lib/session";
import { DEFAULT_SETTINGS, type Settings } from "../lib/settingsStore";
import type { DirStatus } from "../types/fs";
import type { MediaMeta } from "../types/photo";

/** What an export did: nothing, but for what is given. */
export function exportReport(some: Partial<ExportReport> = {}): ExportReport {
  return {
    added: 0,
    kept: 0,
    renamed: 0,
    removed: 0,
    changed: 0,
    missing: 0,
    foreign: 0,
    retouched: 0,
    unmatched: [],
    older: [],
    errors: [],
    cancelled: false,
    ...some,
  };
}

type Handler = (args: Record<string, unknown>) => unknown;

export interface BackendOptions {
  /** How many JPG + ARW pairs are on the card (one camera). */
  photos?: number;
  /** Seconds between them, for all or after each photo (30). 1 makes a burst. */
  apart?: number | number[];
  /** How many clips are on the card. */
  videos?: number;
  /** False: the photos have no EXIF time. */
  exif?: boolean;
  settings?: Partial<Settings>;
  /** What the destination already knows about the event. */
  event?: Partial<EventView>;
  /** What the user answers when asked to confirm (yes). */
  confirms?: boolean;
  /** Answers to add or replace, by command name. */
  commands?: Record<string, Handler>;
}

export interface Backend {
  calls: { cmd: string; args: Record<string, unknown> }[];
  /** How many times the app called this command. */
  count: (cmd: string) => number;
}

let unknown: string[] = [];

/** Commands called without a mock since the last time this was asked. The app
 * catches most errors, so these have to be looked at after each test. */
export function unknownCommands(): string[] {
  const out = unknown;
  unknown = [];
  return out;
}

/** The text of the button pressed in a message box, as the plugin gives it. */
function pressedButton(buttons: unknown, yes: boolean): string {
  if (buttons === "YesNo") return yes ? "Yes" : "No";
  const custom = (buttons as { OkCancelCustom?: [string, string] } | undefined)?.OkCancelCustom;
  return custom ? custom[yes ? 0 : 1] : "Ok";
}

/**
 * A Tauri backend in memory, enough for the whole app: photos at /card, the
 * last folder, and a destination at /dest. No card is connected (`find_cards`).
 * A command it doesn't know fails the test by name (`unknownCommands`).
 */
export function mockBackend(options: BackendOptions = {}): Backend {
  const { photos = 3, apart = 30, videos = 0, exif = true, confirms = true, settings, event, commands } = options;
  const names = Array.from({ length: photos }, (_, i) => `DSC${String(i + 1).padStart(5, "0")}`);
  const stored: Record<string, unknown> = {
    sourceDir: "/card",
    destDir: "/dest",
    settings: { ...DEFAULT_SETTINGS, language: "en", detectFaces: false, ...settings },
  };
  const seconds = (i: number) =>
    Array.isArray(apart) ? apart.slice(0, i).reduce((a, b) => a + b, 0) : i * apart;
  // Rust sends null for what it doesn't have.
  const meta = (i: number): Required<MediaMeta> => ({
    capturedAt: exif ? new Date(Date.UTC(2026, 0, 1, 8) + seconds(i) * 1000).toISOString().slice(0, 19) : null,
    orientation: 1,
    aperture: null,
    shutter: null,
    iso: null,
    focalLength: null,
    lens: null,
    model: "ILCE-6000",
    serial: null,
    exposureS: null,
    isoValue: null,
    fNumber: null,
    focalMm: null,
  });

  const handlers: Record<string, Handler> = {
    "plugin:store|load": () => 1,
    "plugin:store|get": ({ key }) => [stored[key as string] ?? null, (key as string) in stored],
    "plugin:store|set": ({ key, value }) => void (stored[key as string] = value),
    "plugin:updater|check": () => null,
    "plugin:dialog|message": ({ buttons }) => pressedButton(buttons, confirms),
    // Writing is only tested in a destination checked against its source.
    check_dir: ({ source }) =>
      ({ exists: true, isDir: true, readable: true, writable: source ? true : null, overlaps: false }) satisfies DirStatus,
    find_cards: () => ({ cards: [], busy: false }),
    scan_source: () =>
      ({
        photos: names.map((n) => ({
          baseName: n,
          jpgPath: `/card/${n}.JPG`,
          arwPath: `/card/${n}.ARW`,
          sourceDir: "/card",
        })),
        videos: Array.from({ length: videos }, (_, i) => `C${String(i + 1).padStart(4, "0")}`).map((n) => ({
          baseName: n,
          path: `/card/${n}.MP4`,
          sourceDir: "/card",
        })),
        unreadable: [],
      }) satisfies ScanResult,
    index_media: ({ paths, kind }) =>
      (paths as string[]).map((path, i) => ({
        path,
        hash: `hash-${path}`,
        copied: null,
        meta: kind === "photo" ? meta(i) : null,
        error: null,
      })) satisfies IndexResult[],
    session_open: () => ({ photos: {}, videos: {}, names: [], otherComputers: 0 }) satisfies SessionView,
    session_put: () => null,
    event_open: () =>
      ({
        event: {},
        categories: {},
        labels: {},
        clocks: {},
        adjust: {},
        photoAdjust: {},
        ...event,
      }) satisfies EventView,
    event_put: () => null,
    renamed_targets: () => [],
    get_previews: ({ items }) =>
      (items as PreviewRequest[]).map(({ hash }) => ({
        hash,
        info: { hash, thumb: `${hash}-thumb`, preview: hash, width: 6000, height: 4000, overPct: 0, underPct: 0 },
        error: null,
      })) satisfies PreviewResult[],
    warm_previews: () => null,
    cache_size: () => 0,
    editor_program: () => null,
    // Copying never ends, so a test can see that it began.
    copy_media: () => new Promise(() => {}),
    cancel_job: () => true,
    open_dest_folder: () => null,
    archive_meta: () => [],
    export_categories: () => exportReport(),
    ...commands,
  };

  const calls: Backend["calls"] = [];
  mockWindows("main");
  mockConvertFileSrc("linux");
  mockIPC(
    (cmd, args) => {
      const a = (args ?? {}) as Record<string, unknown>;
      calls.push({ cmd, args: a });
      const handler = handlers[cmd];
      if (!handler) {
        unknown.push(cmd);
        throw new Error(`No mock for the command ${cmd}`);
      }
      return handler(a);
    },
    { shouldMockEvents: true },
  );
  return { calls, count: (cmd) => calls.filter((c) => c.cmd === cmd).length };
}
