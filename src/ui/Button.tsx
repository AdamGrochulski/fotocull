import type { ButtonHTMLAttributes, Ref } from "react";
import { Icon, type IconName } from "../components/Icon";
import { keyLabel } from "../lib/keys";
import { Key } from "./Key";
import "./Button.css";

type Native = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "aria-pressed" | "aria-label">;

/**
 * main: violet, the one main action of a step. keep and reject: the decision.
 * keepQuiet: a decision that isn't the usual one ("Only this one"). quiet:
 * everything else. link: a word to click inside a sentence.
 */
export type ButtonVariant = "main" | "keep" | "keepQuiet" | "reject" | "quiet" | "link";

/** s: top bar and rows, m: bottom bar, l: the main action of a step. */
export type ButtonSize = "s" | "m" | "l";

export interface ButtonProps extends Native {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  /** The key that does the same, drawn inside. Take it from the binding. */
  keys?: string;
  /** For a tool that is on or off, or the decision already made. */
  pressed?: boolean;
  /** With an outline: a second action that would be missed without one. */
  outline?: boolean;
  /** As wide as its container. */
  wide?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({
  variant = "quiet",
  size = "m",
  icon,
  keys,
  pressed,
  outline,
  wide,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      className={[
        "ui-button",
        `ui-button--${variant}`,
        `ui-button--${size}`,
        outline && "ui-button--outline",
        wide && "ui-button--wide",
      ]
        .filter(Boolean)
        .join(" ")}
      aria-pressed={pressed}
    >
      {icon && <Icon name={icon} />}
      <span className="ui-button__text">{children}</span>
      {keys && (
        <span className="ui-button__key" aria-hidden>
          <Key k={keys} />
        </span>
      )}
    </button>
  );
}

export interface IconButtonProps extends Native {
  icon: IconName;
  /** What it does: read aloud, and shown on hover with the key. */
  label: string;
  size?: ButtonSize;
  keys?: string;
  pressed?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/** A square button with an icon only. */
export function IconButton({ icon, label, size = "s", keys, pressed, ...rest }: IconButtonProps) {
  return (
    <button
      type="button"
      title={keys ? `${label} (${keyLabel(keys)})` : label}
      {...rest}
      className={`ui-button ui-button--quiet ui-button--${size} ui-button--icon`}
      aria-label={label}
      aria-pressed={pressed}
    >
      <Icon name={icon} />
    </button>
  );
}
