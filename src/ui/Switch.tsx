import type { ReactNode } from "react";
import { keyLabel } from "../lib/keys";
import "./Switch.css";

/** On or off, at once: `<Switch checked={raw} onChange={setRaw}>RAW</Switch>`. */
export function Switch({
  checked,
  onChange,
  children,
  disabled,
  title,
  keys,
  row,
}: {
  checked: boolean;
  onChange: (on: boolean) => void;
  /** Its name, beside it. */
  children: ReactNode;
  disabled?: boolean;
  title?: string;
  /** The key that does the same, shown on hover. */
  keys?: string;
  /** Across the place it is in: the name left, the switch right. */
  row?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      className={`ui-switch ${row ? "ui-switch--row" : ""}`}
      aria-checked={checked}
      disabled={disabled}
      title={title ?? (keys && keyLabel(keys))}
      onClick={() => onChange(!checked)}
    >
      <span className="ui-switch__track" aria-hidden />
      <span className="ui-switch__text">{children}</span>
    </button>
  );
}
