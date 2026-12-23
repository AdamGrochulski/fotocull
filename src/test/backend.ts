import { mockConvertFileSrc, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type { EventView } from "../lib/event";
import { DEFAULT_SETTINGS, type Settings } from "../lib/settingsStore";

type Handler = (args: Record<string, unknown>) => unknown;

export interface BackendOptions {
  /** How many JPG + ARW pairs are on the card (30 s apart, one camera). */
  photos?: number;
  /** False: the photos have no EXIF time. */
  exif?: boolean;
  settings?: Partial<Settings>;
  /** What the destination already knows about the event. */
  event?: Partial<EventView>;
  /** Answers to add or replace, by command name. */
  commands?: Record<string, Handler>;
}

export interface Backend {
  calls: { cmd: string; args: Record<string, unknown> }[];
  /** How many times the app called this command. */
  count: (cmd: string) => number;
}

/**
 * A Tauri backend in memory, enough for the whole app: a card at /card, a
 * destination at /dest, both already chosen. A command it doesn't know fails
 * by name, so a test that needs one says so.
 */
export function mockBackend(options: BackendOptions = {}): Backend {
  const { photos = 3, exif = true, settings, event, commands } = options;
  const names = Array.from({ length: photos }, (_, i) => `DSC${String(i + 1).padStart(5, "0")}`);
  const stored: Record<string, unknown> = {
    sourceDir: "/card",
    destDir: "/dest",
    settings: { ...DEFAULT_SETTINGS, language: "en", detectFaces: false, ...settings },
  };
  const meta = (i: number) => ({
    model: "ILCE-6000",
    orientation: 1,
    ...(exif ? { capturedAt: new Date(Date.UTC(2026, 0, 1, 8) + i * 30_000).toISOString().slice(0, 19) } : {}),
  });

  const handlers: Record<string, Handler> = {
    "plugin:store|load": () => 1,
    "plugin:store|get": ({ key }) => [stored[key as string] ?? null, (key as string) in stored],
    "plugin:store|set": ({ key, value }) => void (stored[key as string] = value),
    "plugin:updater|check": () => null,
    "plugin:dialog|message": () => "Ok",
    check_dir: () => ({ exists: true, isDir: true, readable: true, writable: true }),
    scan_source: () => ({
      photos: names.map((n) => ({
        baseName: n,
        jpgPath: `/card/${n}.JPG`,
        arwPath: `/card/${n}.ARW`,
        sourceDir: "/card",
      })),
      videos: [],
    }),
    index_media: ({ paths }) =>
      (paths as string[]).map((path, i) => ({ path, hash: `hash-${path}`, copied: null, meta: meta(i) })),
    session_open: () => ({ photos: {}, videos: {}, names: [], otherComputers: 0 }),
    session_put: () => null,
    event_open: () => ({
      event: {},
      categories: {},
      labels: {},
      clocks: {},
      adjust: {},
      photoAdjust: {},
      ...event,
    }),
    event_put: () => null,
    renamed_targets: () => [],
    get_previews: ({ items }) =>
      (items as { hash: string }[]).map(({ hash }) => ({
        hash,
        info: { hash, thumb: `${hash}-thumb`, preview: hash, width: 6000, height: 4000, overPct: 0, underPct: 0 },
      })),
    warm_previews: () => null,
    cache_size: () => 0,
    editor_program: () => null,
    // Copying never ends, so a test can see that it began.
    copy_media: () => new Promise(() => {}),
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
      if (!handler) throw new Error(`No mock for the command ${cmd}`);
      return handler(a);
    },
    { shouldMockEvents: true },
  );
  return { calls, count: (cmd) => calls.filter((c) => c.cmd === cmd).length };
}
