import type { ReactNode } from "react";
import { Modal } from "../components/Modal";
import { useT } from "../i18n";
import { IconButton } from "./Button";
import "./Dialog.css";

/**
 * A window with a title, open as long as it is mounted:
 * `{open && <Dialog title="Settings" onClose={close}>...</Dialog>}`.
 * Esc, the cross and a press outside close it; the focus goes back to where
 * it was. The body scrolls when it is long, the actions stay in sight.
 */
export function Dialog({
  title,
  size = "m",
  onClose,
  actions,
  children,
}: {
  title: string;
  /** 420, 560 or 760 px wide. */
  size?: "s" | "m" | "l";
  onClose: () => void;
  /** Buttons at the foot, the main one last. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <Modal label={title} className={`ui-dialog ui-dialog--${size}`} onClose={onClose} holdFocus={false}>
      <header className="ui-dialog__head">
        <h2 className="ui-dialog__title">{title}</h2>
        <IconButton icon="close" label={t.shell.close} onClick={onClose} />
      </header>
      <div className="ui-dialog__body">{children}</div>
      {actions && <footer className="ui-dialog__actions">{actions}</footer>}
    </Modal>
  );
}
