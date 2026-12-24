import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useT } from "../../i18n";
import { DEFAULT_PATTERN } from "../../lib/naming";
import { Field } from "../../ui/Field";

const PARTS = ["name", "nr", "date", "orig"] as const;

/** The pattern of the file names, with a button for each part that is filled
 * in per photo. Saved as a whole, on Enter or when leaving it. */
export function PatternField({
  value,
  disabled,
  onCommit,
}: {
  value: string;
  disabled: boolean;
  onCommit: (pattern: string) => void;
}) {
  const t = useT().done.send;
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  // After an insert the caret goes behind it, not to the end.
  const caret = useRef<number>(undefined);
  useLayoutEffect(() => {
    if (caret.current !== undefined) input.current?.setSelectionRange(caret.current, caret.current);
    caret.current = undefined;
  }, [draft]);

  function insert(token: string) {
    const el = input.current;
    if (!el) return;
    // Not being typed in: at the end.
    const typing = document.activeElement === el;
    const from = typing ? (el.selectionStart ?? draft.length) : draft.length;
    const to = typing ? (el.selectionEnd ?? from) : from;
    el.focus();
    caret.current = from + token.length;
    setDraft(draft.slice(0, from) + token + draft.slice(to));
  }

  return (
    <>
      <Field
        ref={input}
        label={t.pattern}
        hideLabel
        value={draft}
        placeholder={DEFAULT_PATTERN}
        disabled={disabled}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={() => {
          const pattern = draft.trim() || DEFAULT_PATTERN;
          setDraft(pattern);
          if (pattern !== value) onCommit(pattern);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          else if (e.key === "Escape" && draft !== value) setDraft(value);
          else return;
          e.preventDefault();
        }}
      />
      <div className="pattern-parts" role="group" aria-label={t.insert}>
        {PARTS.map((part) => {
          const [label, title] = t.parts[part];
          return (
            <button
              key={part}
              type="button"
              disabled={disabled}
              title={`${title}: {${part}}`}
              // The field keeps the focus and its caret.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insert(`{${part}}`)}
            >
              {label}
            </button>
          );
        })}
      </div>
    </>
  );
}
