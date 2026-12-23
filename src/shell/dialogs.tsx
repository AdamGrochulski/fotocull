import { useSyncExternalStore } from "react";
import { ShootReport } from "../steps/card/ShootReport";
import { useAppState } from "../state/appStore";
import { useT } from "../i18n";
import { Dialog } from "../ui/Dialog";
import { Key } from "../ui/Key";
import { useActiveKeymaps } from "./keymap";
import "./dialogs.css";

export type ShellDialog = "shortcuts" | "shootReport";

let open: ShellDialog | null = null;
const listeners = new Set<() => void>();

/** Open one of the shell's windows; null closes it. */
export function openShellDialog(which: ShellDialog | null) {
  open = which;
  listeners.forEach((l) => l());
}

function useShellDialog(): ShellDialog | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => open,
  );
}

export function ShellDialogs() {
  const which = useShellDialog();
  if (which === "shortcuts") return <Shortcuts />;
  if (which === "shootReport") return <Report />;
  return null;
}

const close = () => openShellDialog(null);

/** Every key that works now, from the keymaps in use. */
function Shortcuts() {
  const t = useT();
  const keymaps = useActiveKeymaps();
  return (
    <Dialog title={t.shell.shortcuts} size="l" onClose={close}>
      <div className="shortcuts">
        {keymaps.map(({ title, bindings }) => {
          // Entries that only fill the menu have no key to list.
          const listed = bindings.filter((b) => b.hint && (b.hint.keys ?? b.keys).length > 0);
          return (
            <section key={title} className="shortcuts__map">
              <h3>{title}</h3>
              <dl>
                {listed.map(({ keys, hint }) => (
                  <div key={hint!.label}>
                    <dt>{hint!.label}</dt>
                    <dd>
                      {(hint!.keys ?? keys).map((k) => (
                        <Key key={k} k={k} />
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          );
        })}
      </div>
    </Dialog>
  );
}

function Report() {
  const t = useT();
  const { shootPhotos } = useAppState();
  return (
    <Dialog title={t.shell.shootReport} size="l" onClose={close}>
      <ShootReport photos={shootPhotos} fallback={<p>{t.shell.noReport}</p>} />
    </Dialog>
  );
}
