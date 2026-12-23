import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useT } from "../../../i18n";
import { sanitizeName } from "../../../lib/names";
import { namePreview } from "../../../state/decisions";
import { Button } from "../../../ui/Button";
import { Field } from "../../../ui/Field";
import "./NameField.css";

const MAX_SHOWN = 6;

/** Names used before that begin like the one being typed. */
export function matching(typed: string, names: readonly string[]): string[] {
  const q = typed.trim().toLowerCase();
  if (!q) return [];
  return names.filter((n) => n.toLowerCase().startsWith(q) && n.toLowerCase() !== q).slice(0, MAX_SHOWN);
}

/**
 * One name for the current photo or the selection, in place of the bottom
 * bar. Enter saves, Esc closes the list and then the field; up and down go
 * through names used before, Enter or Tab takes one.
 */
export function NameField({
  count,
  initial,
  names,
  onSave,
  onClose,
}: {
  count: number;
  initial: string;
  names: readonly string[];
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const tn = t.grid.naming;
  const [value, setValue] = useState(initial);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  useEffect(() => input.current?.select(), []);

  const list = open ? matching(value, names) : [];
  const name = sanitizeName(value);
  // Several photos get "Ania", "Ania_1"...; signs a file can't have change.
  const hint = !value.trim() ? tn.original : !name ? tn.unusable : count > 1 || name !== value.trim() ? namePreview(name, count) : "";

  function take(n: string) {
    setValue(n);
    setOpen(false);
    setAt(-1);
  }

  function onKeyDown(e: KeyboardEvent) {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (e.nativeEvent.isComposing) return;
    if (step && list.length) setAt((at + step + (at < 0 && step < 0 ? 1 : 0) + list.length) % list.length);
    else if ((e.key === "Enter" || e.key === "Tab") && list[at]) take(list[at]);
    else if (e.key === "Enter") onSave(value);
    else if (e.key === "Escape") list.length ? setOpen(false) : onClose();
    else return;
    e.preventDefault();
  }

  return (
    <div className="grid-name" role="group" aria-label={tn.label(count)}>
      <div className="grid-name__field">
        <Field
          row
          ref={input}
          label={tn.label(count)}
          autoFocus
          value={value}
          placeholder={tn.placeholder}
          role="combobox"
          aria-expanded={list.length > 0}
          aria-autocomplete="list"
          aria-controls={list.length > 0 ? listId : undefined}
          aria-activedescendant={list[at] ? `${listId}-${at}` : undefined}
          onChange={(e) => {
            setValue(e.currentTarget.value);
            setOpen(true);
            setAt(-1);
          }}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
        />
        {list.length > 0 && (
          <ul id={listId} className="grid-name__list" role="listbox" aria-label={tn.suggestions}>
            {list.map((n, k) => (
              <li
                key={n}
                id={`${listId}-${k}`}
                role="option"
                aria-selected={k === at}
                // On press, before the field loses the focus.
                onMouseDown={(e) => {
                  e.preventDefault();
                  take(n);
                }}
              >
                {n}
              </li>
            ))}
          </ul>
        )}
      </div>
      <span className="grid-name__hint" aria-live="polite">
        {hint}
      </span>
      <Button onClick={onClose}>{t.common.cancel}</Button>
      <Button variant="main" onClick={() => onSave(value)}>
        {tn.apply}
      </Button>
    </div>
  );
}
