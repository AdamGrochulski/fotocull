import { useId, useState } from "react";
import { useT } from "../../../i18n";
import { sanitizeName } from "../../../lib/names";
import { namePreview } from "../../../state/decisions";
import { Button } from "../../../ui/Button";
import { NameCombobox } from "../../../ui/NameCombobox";
import "./NameField.css";

/** One name for the current photo or the selection, in place of the bottom
 * bar. Enter saves, Esc closes it. */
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
  const id = useId();
  const name = sanitizeName(value);
  // Several photos get "Ania", "Ania_1"...; signs a file can't have change.
  const hint = !value.trim()
    ? tn.original
    : !name
      ? t.choose.name.unusable
      : count > 1 || name !== value.trim()
        ? namePreview(name, count)
        : "";

  return (
    <div className="grid-name" role="group" aria-label={tn.label(count)}>
      <label htmlFor={id}>{tn.label(count)}</label>
      <NameCombobox
        id={id}
        value={value}
        onChange={setValue}
        names={names}
        placeholder={tn.placeholder}
        onAccept={() => onSave(value)}
        onCancel={onClose}
      />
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
