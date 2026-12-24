import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { menuStep } from "./Menu";
import "./SideTabs.css";

/**
 * Sections named on the left, the open one on the right. Up, Down, Home and
 * End go through them. The open tab takes the focus when they appear.
 */
export function SideTabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
  children,
}: {
  label: string;
  tabs: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  children: ReactNode;
}) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const focusTab = (at: number) => list.current?.querySelectorAll("button")[at]?.focus();
  const at = tabs.findIndex((t) => t.value === value);
  // After the dialog has given the focus to its first button.
  useEffect(() => {
    focusTab(at);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onKeyDown(e: KeyboardEvent) {
    const to = menuStep(e.key, at, tabs.length);
    if (to === undefined) return;
    e.preventDefault();
    onChange(tabs[to].value);
    focusTab(to);
  }

  return (
    <div className="side-tabs">
      <div ref={list} className="side-tabs__list" role="tablist" aria-label={label} aria-orientation="vertical" onKeyDown={onKeyDown}>
        {tabs.map((t) => (
          <button
            key={t.value}
            type="button"
            role="tab"
            id={`${id}-${t.value}`}
            aria-selected={t.value === value}
            aria-controls={`${id}-panel`}
            tabIndex={t.value === value ? 0 : -1}
            onClick={() => onChange(t.value)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="side-tabs__panel" role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${value}`}>
        {children}
      </div>
    </div>
  );
}
