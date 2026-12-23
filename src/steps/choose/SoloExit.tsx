import { useEffect, useRef, useState } from "react";
import { useT } from "../../i18n";
import { Icon } from "../../components/Icon";
import { Key } from "../../ui/Key";
import "./SoloExit.css";

/** How long the hint stays, and the button after the pointer rests. */
const SHOWN_MS = 2000;

/**
 * The way back from only the photo, in its corner: with a hint at first, then
 * a small button whenever the pointer moves. The keys are Tab and Esc.
 */
export function SoloExit({ onExit }: { onExit: () => void }) {
  const t = useT().shell;
  const [shown, setShown] = useState(true);
  const [hint, setHint] = useState(true);
  const timer = useRef(0);
  useEffect(() => {
    const later = () => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        setShown(false);
        setHint(false);
      }, SHOWN_MS);
    };
    const moved = () => {
      setShown(true);
      later();
    };
    later();
    window.addEventListener("pointermove", moved);
    window.addEventListener("pointerdown", moved);
    return () => {
      window.clearTimeout(timer.current);
      window.removeEventListener("pointermove", moved);
      window.removeEventListener("pointerdown", moved);
    };
  }, []);
  if (!shown) return null;
  return (
    <button type="button" className="solo-exit" tabIndex={-1} onClick={onExit} aria-label={t.close}>
      {hint ? <span role="status">{t.solo}</span> : <Key k="Escape" />}
      <Icon name="close" />
    </button>
  );
}
