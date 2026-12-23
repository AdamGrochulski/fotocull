import { useEffect, useLayoutEffect, useRef } from "react";
import { agendaOn } from "../lib/templates";
import { useAppState } from "../state/appStore";
import { closeEventDialog, openEventDialog, useEventDialog, type EventSection } from "../state/eventDialog";
import { useT } from "../i18n";
import { Dialog } from "../ui/Dialog";
import { Segmented } from "../ui/Segmented";
import { Agenda } from "./Agenda";
import { Categories } from "./Categories";
import { Clocks } from "./Clocks";
import { EventSummary } from "./EventSummary";
import "./EventDialog.css";

const TABS = ["categories", "agenda", "clocks", "report"] as const satisfies readonly EventSection[];

const BODY = { categories: Categories, agenda: Agenda, clocks: Clocks, report: EventSummary };

/** The event window: categories, agenda, camera clocks and the summary. Opens
 * once a card was scanned: that is when the destination's event is known. */
export function EventDialog() {
  const section = useEventDialog();
  const { phase, event } = useAppState();
  const t = useT().event;
  const known = phase !== "setup" && phase !== "scanning";
  useEffect(() => {
    if (!known) closeEventDialog();
  }, [known]);
  // Every tab starts at its top.
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const scroller = body.current?.parentElement;
    if (scroller) scroller.scrollTop = 0;
  }, [section]);
  if (!section || !known) return null;
  const tabs = TABS.filter((s) => s !== "agenda" || agendaOn(event.info));
  const Body = BODY[section];

  return (
    <Dialog title={t.dialog.title} size="l" onClose={closeEventDialog}>
      <div className="ev" ref={body}>
        <div className="ev__tabs">
          <Segmented
            label={t.dialog.title}
            options={tabs.map((s) => ({ value: s, label: t.tabs[s] }))}
            value={section}
            onChange={openEventDialog}
          />
        </div>
        <Body />
      </div>
    </Dialog>
  );
}
