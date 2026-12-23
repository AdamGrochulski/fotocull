import type { ReactNode } from "react";
import "./Segmented.css";

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  /** Shown after the label, quieter. */
  count?: number;
  disabled?: boolean;
  title?: string;
}

/** One of a few, all in sight. Buttons and not radios: the arrow keys belong
 * to the photos. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  /** What is chosen here, read aloud. */
  label: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="ui-segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className="ui-segmented__option"
          aria-pressed={o.value === value}
          disabled={o.disabled}
          title={o.title}
          onClick={() => onChange(o.value)}
        >
          {o.label}
          {/* A space, so it isn't read as "Kept3". */}
          {o.count !== undefined && " "}
          {o.count !== undefined && <span className="ui-segmented__count">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}
