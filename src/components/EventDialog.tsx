import { openEventDialog } from "../state/eventDialog";
import { useT } from "../i18n";

/** Opens the event window. Only the old review and grid use it; the "..."
 * menu has the same. */
export function EventButton() {
  const t = useT().event;
  return (
    <button className="fc-btn" onClick={() => openEventDialog()} title={t.buttonTitle}>
      {t.button}
    </button>
  );
}
