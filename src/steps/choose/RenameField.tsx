import { useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { useT } from "../../i18n";
import { sanitizeName } from "../../lib/names";
import "./RenameField.css";

/**
 * A field for a photo's name that offers the names used before. Up and Down
 * move in the list, Tab or Enter takes the marked name. With nothing marked
 * Enter is `onAccept`; Esc closes the list, then is `onCancel`.
 */
export function RenameField({
  value,
  onChange,
  suggestions,
  onAccept,
  onCancel,
  onLeave,
  placeholder,
  label,
  inputRef: givenRef,
}: {
  value: string;
  onChange: (v: string) => void;
  suggestions: string[];
  onAccept: () => void;
  onCancel?: () => void;
  /** The focus went elsewhere in the app. */
  onLeave?: () => void;
  placeholder: string;
  /** Read aloud; without it the placeholder is. */
  label?: string;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const t = useT().choose.name;
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const ownRef = useRef<HTMLInputElement>(null);
  const inputRef = givenRef ?? ownRef;

  const matches = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return [];
    return suggestions.filter((s) => s.toLowerCase().startsWith(q) && s.toLowerCase() !== q).slice(0, 6);
  }, [value, suggestions]);
  const showList = open && matches.length > 0;
  // Characters a file name can't hold are replaced on save; say so up front.
  const typed = value.trim();
  const savedAs = sanitizeName(value);

  function close() {
    setOpen(false);
    setHighlight(-1);
  }

  function choose(name: string) {
    onChange(name);
    close();
    inputRef.current?.focus();
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    const n = matches.length;
    if (showList && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      setHighlight((h) => (e.key === "ArrowDown" ? (h + 1) % n : h <= 0 ? n - 1 : h - 1));
    } else if (showList && highlight >= 0 && (e.key === "Tab" || e.key === "Enter")) {
      e.preventDefault();
      choose(matches[highlight]);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (e.repeat) return;
      onAccept();
      e.currentTarget.blur();
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (showList) return close();
      onCancel?.();
      e.currentTarget.blur();
    }
  }

  return (
    <div className="rename">
      <input
        ref={inputRef}
        className="rename__input"
        value={value}
        placeholder={placeholder}
        aria-label={label}
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={showList}
        aria-autocomplete="list"
        onChange={(e) => {
          onChange(e.currentTarget.value);
          setOpen(true);
          setHighlight(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          // Another window came to the front: the field is still being typed in.
          if (document.hasFocus()) onLeave?.();
        }}
        onKeyDown={onKeyDown}
      />
      {typed && savedAs !== typed && (
        <span className="rename__hint" aria-live="polite">
          {savedAs ? t.savedAs(savedAs) : t.unusable}
        </span>
      )}
      {showList && (
        <ul className="rename__list" role="listbox">
          {matches.map((name, i) => (
            <li
              key={name}
              role="option"
              aria-selected={i === highlight}
              // Mouse-down (not click) so it fires before the input's blur.
              onMouseDown={(e) => {
                e.preventDefault();
                choose(name);
              }}
              onMouseEnter={() => setHighlight(i)}
            >
              {name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
