import { useEffect, useRef, useState, type ReactNode } from "react";
import { keyLabel, runKeymap, shortcutsOff, type Binding } from "../lib/keys";
import { useT } from "../i18n";

/** Listen to the keyboard with a view's keymap. The latest bindings are used,
 * so handlers never go stale; one listener for the life of the view. */
export function useKeymap(bindings: Binding[]) {
  const latest = useRef(bindings);
  latest.current = bindings;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => void runKeymap(latest.current, e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** Whether the full shortcut list is open (survives photo and view changes). */
let showAllKeysPref = false;

/** Fold the list again (between tests). */
export function resetKeyLegend() {
  showAllKeysPref = false;
}

/**
 * The shortcuts of a view, from its keymap: one quiet line of the main ones,
 * `?` (or the toggle) for the rest. Keeps the photo as large as possible.
 */
export function KeyLegend({
  bindings,
  className = "review-keys",
  lead,
}: {
  bindings: Binding[];
  className?: string;
  /** Shown before the keys (the grid's selection count). */
  lead?: ReactNode;
}) {
  const t = useT();
  const [all, setAll] = useState(showAllKeysPref);
  const toggle = () => setAll((v) => (showAllKeysPref = !v));
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (shortcutsOff(e)) return;
      if (e.key === "?" && !e.repeat) toggle();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const hinted = bindings.filter((b) => b.hint);
  const main = hinted.filter((b) => !b.hint!.more);
  const more = hinted.filter((b) => b.hint!.more);
  const hint = (b: Binding) => {
    const keys = b.hint!.keys ?? b.keys;
    return (
      <span key={b.hint!.label + keys.join()}>
        {keys.map((k, i) => (
          <span key={k}>
            {i > 0 && "/"}
            <kbd>{keyLabel(k)}</kbd>
          </span>
        ))}{" "}
        {b.hint!.label}
      </span>
    );
  };
  return (
    <div className={className} aria-label={t.common.keys.title}>
      {lead}
      {main.map(hint)}
      {all && more.map(hint)}
      {more.length > 0 && (
        <button className="review-keys__more" onClick={toggle} title={t.common.keys.moreTitle}>
          {all ? t.common.keys.less : t.common.keys.more}
        </button>
      )}
    </div>
  );
}
