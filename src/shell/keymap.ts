import { useEffect, useRef, useSyncExternalStore } from "react";
import { runKeymap, type Binding, type BindingGroup } from "../lib/keys";
import type { MenuItem } from "../ui/Menu";

/** The keymap of a view on the screen, with its heading in the list. */
export interface Keymap {
  title: string;
  bindings: Binding[];
}

interface Entry {
  latest: { current: Keymap };
  base: boolean;
}

const entries: Entry[] = [];
const listeners = new Set<() => void>();
let version = 0;

/** The keymaps in use: the views' in the order they appeared, then the
 * shell's own. A key in two of them belongs to the first. */
export function activeKeymaps(): Keymap[] {
  return [...entries.filter((e) => !e.base), ...entries.filter((e) => e.base)].map((e) => e.latest.current);
}

// One listener for all: a second would take what the first let through, and
// what it stopped the browser from doing would look handled.
function onKey(e: KeyboardEvent) {
  runKeymap(
    activeKeymaps().flatMap((k) => k.bindings),
    e,
  );
}

function changed() {
  version++;
  listeners.forEach((l) => l());
}

/**
 * The keys of a view while it is on the screen. The same table gives the
 * entries of the "..." menu (`menu`) and of the list of shortcuts (`hint`).
 * The latest bindings are used, so handlers never go stale. `base` is for the
 * shell, whose keys work under every view.
 */
export function useKeymap(bindings: Binding[], title: string, { base = false } = {}) {
  const latest = useRef<Keymap>({ title, bindings });
  latest.current = { title, bindings };
  useEffect(() => {
    const entry: Entry = { latest, base };
    if (entries.length === 0) window.addEventListener("keydown", onKey);
    entries.push(entry);
    return () => {
      entries.splice(entries.indexOf(entry), 1);
      if (entries.length === 0) window.removeEventListener("keydown", onKey);
      changed();
    };
  }, [base]);
  // After every render: labels and toggles may have changed.
  useEffect(changed);
}

/** The keymaps in use, following changes. Not for a component that calls
 * `useKeymap` itself: each would keep updating the other. */
export function useActiveKeymaps(): Keymap[] {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
  return activeKeymaps();
}

export const GROUPS = ["view", "photo"] as const satisfies readonly BindingGroup[];

/** Menu entries of the bindings that ask for one: the groups with their names,
 * then the rest with a line between keymaps. */
export function menuItems(keymaps: Keymap[], names: Record<BindingGroup, string>): MenuItem[] {
  const all = keymaps.map(({ bindings }) => bindings.filter((b) => b.menu && b.hint));
  const parts = [
    ...GROUPS.map((g) => ({ heading: names[g] as string | undefined, bindings: all.flat().filter((b) => b.group === g) })),
    ...all.map((bindings) => ({ heading: undefined, bindings: bindings.filter((b) => !b.group) })),
  ].filter((p) => p.bindings.length > 0);
  return parts.flatMap(({ heading, bindings }, k) =>
    bindings.map((b, i) => ({
      id: `${k}-${i}`,
      label: b.hint!.label,
      keys: b.keys[0],
      ...(i === 0 && { heading, separated: k > 0 }),
      ...b.menu,
      // As if its key was pressed, without Shift.
      onSelect: () => void b.run(new KeyboardEvent("keydown", { key: b.keys[0] ?? "" })),
    })),
  );
}
