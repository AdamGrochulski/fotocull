import { useId, type InputHTMLAttributes, type ReactElement, type ReactNode, type Ref } from "react";
import "./Field.css";

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "id" | "children"> {
  label: ReactNode;
  /** The label is only read aloud (the place says what it is). */
  hideLabel?: boolean;
  /** Label and field on one line. */
  row?: boolean;
  /** After the field: a unit ("s"). */
  suffix?: ReactNode;
  /** One short line under it. */
  hint?: ReactNode;
  /** What is wrong with the value; takes the hint's place. */
  error?: ReactNode;
  ref?: Ref<HTMLInputElement>;
  /** Another control instead of a text field, given the props that tie it to
   * the label: `{(props) => <select {...props}>...</select>}`. */
  children?: (props: { id: string; className: string; "aria-describedby"?: string }) => ReactElement;
}

/** A labelled field: `<Field label="Name" value={v} onChange={...} />`. */
export function Field({ label, hideLabel, row, suffix, hint, error, children, ...input }: FieldProps) {
  const id = useId();
  const note = error ?? hint;
  const props = {
    id,
    className: "ui-field__input",
    "aria-describedby": note ? `${id}-note` : undefined,
  };
  return (
    <div className={`ui-field ${row ? "ui-field--row" : ""}`}>
      <label htmlFor={id} className={hideLabel ? "ui-field__hidden" : "ui-field__label"}>
        {label}
      </label>
      {children ? (
        children(props)
      ) : (
        <input autoComplete="off" spellCheck={false} {...input} {...props} aria-invalid={error ? true : undefined} />
      )}
      {suffix && <span className="ui-field__suffix">{suffix}</span>}
      {note && (
        <span id={`${id}-note`} className={`ui-field__note ${error ? "is-error" : ""}`}>
          {note}
        </span>
      )}
    </div>
  );
}
