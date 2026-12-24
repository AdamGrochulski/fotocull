import { Icon, type IconName } from "../components/Icon";
import { keyLabel } from "../lib/keys";
import { useT } from "../i18n";
import "./Key.css";

const ARROWS: Record<string, IconName> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
};

/** One key or combo, named as `combo()` names it: `<Key k="Mod+Z" />`.
 * Arrows are drawn, so they look the same with every font. */
export function Key({ k }: { k: string }) {
  const names = useT().shell.keyNames;
  const arrow = ARROWS[k];
  if (arrow) {
    return (
      <kbd className="ui-key" aria-label={names[k as keyof typeof names]}>
        <Icon name={arrow} />
      </kbd>
    );
  }
  return <kbd className="ui-key">{k === "Space" ? names.Space : keyLabel(k)}</kbd>;
}
