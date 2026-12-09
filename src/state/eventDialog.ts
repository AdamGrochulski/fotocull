import { useSyncExternalStore } from "react";

/** Which part of the event window is open (null: closed). */
export type EventSection = "categories" | "agenda" | "clocks" | "export" | "report";

let open: EventSection | null = null;
const listeners = new Set<() => void>();

function set(next: EventSection | null) {
  open = next;
  listeners.forEach((l) => l());
}

export function openEventDialog(section: EventSection = "categories") {
  set(section);
}

export function closeEventDialog() {
  set(null);
}

/** The open section of the event window, or null. */
export function useEventDialog(): EventSection | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => open,
  );
}
