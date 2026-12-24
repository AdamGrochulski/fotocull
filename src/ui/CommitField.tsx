import { useEffect, useState, type ReactNode } from "react";
import { Field } from "./Field";

/**
 * A field for a value saved as a whole: on Enter or when leaving it. Esc puts
 * the saved value back (the next Esc closes the window it is in).
 */
export function CommitField({
  value,
  onCommit,
  allowEmpty,
  ...field
}: {
  label: ReactNode;
  hideLabel?: boolean;
  row?: boolean;
  hint?: ReactNode;
  title?: string;
  placeholder?: string;
  disabled?: boolean;
  value: string;
  /** Return false for something that isn't a value: the saved one comes back. */
  onCommit: (value: string) => void | false;
  /** Empty is saved too (back to a default) instead of being put back. */
  allowEmpty?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <Field
      {...field}
      value={draft}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={() => {
        if (draft.trim() === value) return setDraft(value);
        if ((!draft.trim() && !allowEmpty) || onCommit(draft) === false) setDraft(value);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === "Escape" && draft !== value) {
          e.preventDefault();
          setDraft(value);
        }
      }}
    />
  );
}
