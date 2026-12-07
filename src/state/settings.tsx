import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { load, type Store } from "@tauri-apps/plugin-store";
import {
  DEFAULT_SETTINGS,
  SETTINGS_FILE,
  SETTINGS_KEY,
  normalizeSettings,
  type Settings,
  type ViewPrefs,
} from "../lib/settingsStore";

interface SettingsState {
  settings: Settings;
  /** The settings file, which also keeps the last folders. */
  store: Store | null;
  update: (patch: Partial<Omit<Settings, "version" | "view">>) => void;
  updateView: (patch: Partial<ViewPrefs>) => void;
  dialogOpen: boolean;
  openSettings: () => void;
  closeSettings: () => void;
}

const SettingsContext = createContext<SettingsState | null>(null);

/** Loads the settings before the app renders, so views start as they were left. */
export function SettingsProvider({ children }: { children: ReactNode }) {
  const [store, setStore] = useState<Store | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [ready, setReady] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const latest = useRef(settings);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const s = await load(SETTINGS_FILE, { autoSave: true });
        const loaded = normalizeSettings(await s.get(SETTINGS_KEY));
        if (cancelled) return;
        latest.current = loaded;
        setSettings(loaded);
        setStore(s);
      } catch (err) {
        console.error("Failed to load settings:", err);
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const save = useCallback(
    (next: Settings) => {
      latest.current = next;
      setSettings(next);
      store?.set(SETTINGS_KEY, next).catch((err) => console.error("Failed to save settings:", err));
    },
    [store],
  );

  const value = useMemo<SettingsState>(
    () => ({
      settings,
      store,
      update: (patch) => save({ ...latest.current, ...patch }),
      updateView: (patch) => save({ ...latest.current, view: { ...latest.current.view, ...patch } }),
      dialogOpen,
      openSettings: () => setDialogOpen(true),
      closeSettings: () => setDialogOpen(false),
    }),
    [settings, store, save, dialogOpen],
  );

  if (!ready) return null;
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsState {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used inside <SettingsProvider>");
  return ctx;
}
