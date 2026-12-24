import { useState, type ReactNode } from "react";
import { useT } from "../../i18n";
import { Button } from "../../ui/Button";

/** A list that shows its first few until asked for all. */
export function Capped<T>({
  items,
  max = 6,
  className,
  children,
}: {
  items: readonly T[];
  max?: number;
  className: string;
  children: (item: T, index: number) => ReactNode;
}) {
  const t = useT().done;
  const [all, setAll] = useState(false);
  // One more is no longer than the button.
  const shown = all || items.length <= max + 1 ? items : items.slice(0, max);
  return (
    <>
      <ul className={className}>{shown.map(children)}</ul>
      {shown.length < items.length && (
        <div>
          <Button variant="link" onClick={() => setAll(true)}>
            {t.showAll(items.length)}
          </Button>
        </div>
      )}
    </>
  );
}
