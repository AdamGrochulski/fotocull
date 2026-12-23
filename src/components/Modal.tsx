import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

/**
 * A small window over the review, open as long as it is mounted. The native
 * modal `<dialog>` keeps Tab inside, closes on Esc and gives the focus back.
 */
export function Modal({
  label,
  className,
  onClose,
  onKeyDown,
  children,
}: {
  label: string;
  className: string;
  onClose: () => void;
  onKeyDown?: (e: KeyboardEvent<HTMLDialogElement>) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // A layout effect: its cleanup closes the dialog while it is still in the
  // page, which is what returns the focus.
  useLayoutEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={label}
      // The event comes late: StrictMode has the dialog open again by then.
      onClose={(e) => !e.currentTarget.open && onClose()}
      onKeyDown={onKeyDown}
      onMouseDown={(e) => {
        // A press on anything else leaves the focus in its field.
        if (!(e.target as HTMLElement).closest("input, button")) e.preventDefault();
        // The backdrop counts as the dialog itself, so go by the place.
        const r = e.currentTarget.getBoundingClientRect();
        const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        if (e.target === e.currentTarget && !inside) onClose();
      }}
    >
      {children}
    </dialog>
  );
}
