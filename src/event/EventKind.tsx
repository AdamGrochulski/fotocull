import { agendaOn, TEMPLATE_IDS } from "../lib/templates";
import { useAppState } from "../state/appStore";
import { openEventDialog } from "../state/eventDialog";
import { useT } from "../i18n";
import { Button } from "../ui/Button";
import { Switch } from "../ui/Switch";

/** What kind of event it is, and whether it has an agenda. */
export function EventKind() {
  const { event, categoryList, photos, updateEvent, pickTemplate } = useAppState();
  const t = useT().event.templates;
  const agenda = agendaOn(event.info);
  const talks = categoryList.filter((c) => c.kind === "lecture").length;
  return (
    <section className="ev-part">
      <h3>{t.label}</h3>
      <div className="ev-kinds" role="group" aria-label={t.label} title={t.hint}>
        {TEMPLATE_IDS.map((id) => (
          <button
            key={id}
            type="button"
            className="ev-kind"
            aria-pressed={event.info.template === id}
            onClick={() => pickTemplate(id)}
            disabled={photos.length === 0}
          >
            <b>{t.names[id]}</b>
            <span>{t.about[id]}</span>
          </button>
        ))}
      </div>
      <div className="ev-agenda-row">
        <Switch
          checked={agenda}
          title={t.agendaTitle}
          disabled={photos.length === 0}
          onChange={(on) => updateEvent({ event: { agenda: on } })}
        >
          {t.agenda}
        </Switch>
        {agenda && (
          <>
            {talks > 0 && <span className="ev-note">{t.lectures(talks)}</span>}
            <Button variant="link" onClick={() => openEventDialog("agenda")}>
              {talks > 0 ? t.agendaEdit : t.agendaPaste}
            </Button>
          </>
        )}
      </div>
    </section>
  );
}
