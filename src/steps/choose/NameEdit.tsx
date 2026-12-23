import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { useT } from "../../i18n";
import { focusInstead } from "../../lib/keys";
import { sanitizeName } from "../../lib/names";
import { useAppState } from "../../state/appStore";
import { NameCombobox } from "../../ui/NameCombobox";
import "./NameEdit.css";

export interface NameEditHandle {
  /** Start typing (N). */
  edit: () => void;
}

/**
 * The photo's name: click it to type another. Enter or leaving the field saves,
 * Esc puts the old one back. Empty, or the photo's own name, means no new name.
 */
export function NameEdit({
  original,
  name,
  onSave,
  locked,
  ref,
}: {
  original: string;
  /** The new name, "" when there is none. */
  name: string;
  onSave: (name: string) => void;
  /** Copied: the name is final. */
  locked?: boolean;
  ref?: Ref<NameEditHandle>;
}) {
  const t = useT().choose.name;
  const { nameSuggestions } = useAppState();
  const [typed, setTyped] = useState<string | null>(null);
  // Closing the field takes the focus from it, which would save again.
  const done = useRef(true);

  const button = useRef<HTMLButtonElement>(null);
  const editing = typed !== null;
  useEffect(() => {
    if (!editing) return;
    // Closed with a key: on to the name again, not to nowhere.
    return () => focusInstead(button.current);
  }, [editing]);

  function edit() {
    if (locked) return;
    done.current = false;
    setTyped(name || original);
  }
  useImperativeHandle(ref, () => ({ edit }));

  function close(save: boolean) {
    if (done.current) return;
    done.current = true;
    const v = (typed ?? "").trim();
    if (save) onSave(v === original ? "" : v);
    setTyped(null);
  }

  if (typed === null) {
    const text = name || original;
    return locked ? (
      <span className="name" title={text}>
        {text}
      </span>
    ) : (
      <button
        ref={button}
        type="button"
        className="name"
        onClick={edit}
        title={name ? t.renamedTitle(name, original) : t.title(original)}
      >
        {text}
      </button>
    );
  }
  // Characters a file name can't hold are replaced on save; say so up front.
  const savedAs = sanitizeName(typed);
  return (
    <div className="name-edit">
      {typed.trim() && savedAs !== typed.trim() && (
        <span className="name-edit__hint" aria-live="polite">
          {savedAs ? t.savedAs(savedAs) : t.unusable}
        </span>
      )}
      <NameCombobox
        value={typed}
        onChange={setTyped}
        names={nameSuggestions}
        onAccept={() => close(true)}
        onCancel={() => close(false)}
        onLeave={() => close(true)}
        placeholder={original}
        label={t.label}
      />
    </div>
  );
}
