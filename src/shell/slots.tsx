import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Where a step puts what belongs in the frame. */
type Slot = "tools" | "line" | "bar";

interface Frame {
  slots: Record<Slot, HTMLElement | null>;
  solo: boolean;
  setSolo: (on: boolean) => void;
}

const FrameContext = createContext<Frame>({
  slots: { tools: null, line: null, bar: null },
  solo: false,
  setSolo: () => {},
});

export const FrameProvider = FrameContext.Provider;

/** For the shell: the slots' elements and whether only the photo is shown. */
export function useFrameState() {
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const [line, setLine] = useState<HTMLElement | null>(null);
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const [solo, setSolo] = useState(false);
  return { frame: { slots: { tools, line, bar }, solo, setSolo }, setTools, setLine, setBar };
}

function useSlot(slot: Slot, children: ReactNode) {
  const el = useContext(FrameContext).slots[slot];
  return el && createPortal(children, el);
}

/** Buttons at the right of the top bar, before "...": size "s". */
export function TopTools({ children }: { children: ReactNode }) {
  return useSlot("tools", children);
}

/** A thin line across, right above the bottom bar (the session line). */
export function SessionLineSlot({ children }: { children: ReactNode }) {
  return useSlot("line", children);
}

/** The bottom bar, 60 px high; it is there only while something is in it. */
export function BottomBar({ children }: { children: ReactNode }) {
  return useSlot("bar", children);
}

/** Only the photo: `[solo, setSolo]`. The top bar and the bottom bar go away,
 * the session line stays. Leaving the view that turned it on ends it. */
export function useSolo(): [boolean, (on: boolean) => void] {
  const { solo, setSolo } = useContext(FrameContext);
  useEffect(() => () => setSolo(false), [setSolo]);
  return [solo, setSolo];
}
