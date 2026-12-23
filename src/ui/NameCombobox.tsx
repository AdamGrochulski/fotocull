import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useT } from "../i18n";
import { matching } from "../lib/names";
import "./NameCombobox.css";

/**
 * A field for a photo's name that offers the names used before, above it. It
 * takes the focus when it appears. Up and Down move in the list, Tab or Enter
 * takes the marked name. With nothing marked Enter is `onAccept`; Esc closes
 * the list, then is `onCancel`.
 */
export function NameCombobox({
  value,
  onChange,
  names,
  onAccept,
  onCancel,
  onLeave,
  placeholder,
  label,
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  /** Names used before. */
  names: readonly string[];
  onAccept: () => void;
  onCancel: () => void;
  /** The focus went elsewhere in the app. */
  onLeave?: () => void;
  placeholder: string;
  /** Read aloud, when no label on the screen points at `id`. */
  label?: string;
  id?: string;
}) {
  const t = useT().choose.name;
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const list = open ? matching(value, names) : [];

  function take(name: string) {
    onChange(name);
    setOpen(false);
    setAt(-1);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing) return;
    const n = list.length;
    if (n > 0 && e.key === "ArrowDown") setAt((at + 1) % n);
    else if (n > 0 && e.key === "ArrowUp") setAt(at <= 0 ? n - 1 : at - 1);
    else if ((e.key === "Enter" || e.key === "Tab") && list[at]) take(list[at]);
    else if (e.key === "Enter") e.repeat || onAccept();
    else if (e.key === "Escape") n > 0 ? setOpen(false) : onCancel();
    else return;
    e.preventDefault();
  }

  return (
    <div className="ui-name">
      <input
        ref={input}
        id={id}
        className="ui-name__input"
        value={value}
        placeholder={placeholder}
        aria-label={label}
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={list.length > 0}
        aria-autocomplete="list"
        aria-controls={list.length > 0 ? listId : undefined}
        aria-activedescendant={list[at] ? `${listId}-${at}` : undefined}
        onChange={(e) => {
          onChange(e.currentTarget.value);
          setOpen(true);
          setAt(-1);
        }}
        onBlur={() => {
          setOpen(false);
          // Another window came to the front: the field is still being typed in.
          if (document.hasFocus()) onLeave?.();
        }}
        onKeyDown={onKeyDown}
      />
      {list.length > 0 && (
        <ul id={listId} className="ui-name__list" role="listbox" aria-label={t.suggestions}>
          {list.map((name, i) => (
            <li
              key={name}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === at}
              // On press, before the field loses the focus.
              onMouseDown={(e) => {
                e.preventDefault();
                take(name);
              }}
            >
              {name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
