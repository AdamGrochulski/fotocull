import { useEffect, useSyncExternalStore } from "react";
import type { Update } from "@tauri-apps/plugin-updater";
import { findUpdate, installUpdate } from "../../lib/updates";
import { useAppState } from "../../state/appStore";
import { useT } from "../../i18n";
import { Button } from "../../ui/Button";

interface State {
  update: Update | null;
  dismissed: boolean;
  installing: boolean;
  /** 0..1, or null when the size isn't known. */
  progress: number | null;
  error: string | null;
}

// Outside the view: a download goes on while the user is in another step, and
// GitHub is asked once per run.
let state: State = { update: null, dismissed: false, installing: false, progress: null, error: null };
let checked = false;
const listeners = new Set<() => void>();

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Offers a newer version. Installing it restarts the app. */
export function UpdateNotice() {
  const t = useT().card.update;
  const { mayRestart } = useAppState();
  const { update, dismissed, installing, progress, error } = useSyncExternalStore(subscribe, () => state);

  useEffect(() => {
    if (checked) return;
    checked = true;
    void findUpdate().then((found) => set({ update: found }));
  }, []);

  if (!update || dismissed) return null;

  async function install() {
    if (!update || state.installing) return;
    set({ installing: true, progress: null, error: null });
    try {
      await installUpdate(update, (p) => set({ progress: p }), mayRestart);
      set({ installing: false });
    } catch (err) {
      set({ installing: false, error: String(err) });
    }
  }

  return (
    <div className="card-update" role="status">
      <span className="card-update__text">
        {error
          ? t.failed(error)
          : installing
            ? `${t.installing(update.version)}${progress === null ? "" : ` (${Math.round(progress * 100)}%)`}...`
            : t.available(update.version, update.currentVersion)}
      </span>
      {!installing && (
        <>
          <Button size="s" onClick={() => set({ dismissed: true })}>
            {t.later}
          </Button>
          <Button size="s" outline onClick={() => void install()}>
            {error ? t.tryAgain : t.install}
          </Button>
        </>
      )}
    </div>
  );
}
