import { Fragment } from "react";
import type { RowKind } from "../lib/agenda";
import { openEventDialog } from "../state/eventDialog";
import { useLang, useT } from "../i18n";
import { Button } from "../ui/Button";
import { Field } from "../ui/Field";
import { useAgendaImport, type AgendaLine } from "./useAgendaImport";

const KINDS = ["lecture", "break", "skip"] as const satisfies readonly RowKind[];

/** Paste the agenda; its talks become categories. Shows what was recognised
 * before saving. */
export function Agenda() {
  const t = useT().event.agenda;
  const a = useAgendaImport(() => openEventDialog("categories"));
  return (
    <>
      <section className="ev-part">
        <Field
          row
          label={t.date}
          title={t.dateTitle}
          type="date"
          value={a.date}
          onChange={(e) => a.setDate(e.currentTarget.value)}
        />
        <Field label={t.text}>
          {(props) => (
            <textarea
              {...props}
              className={`${props.className} ev-agenda`}
              rows={7}
              value={a.text}
              placeholder={t.placeholder}
              spellCheck={false}
              onChange={(e) => a.setText(e.currentTarget.value)}
            />
          )}
        </Field>
      </section>

      {a.rows.length > 0 && (
        <section className="ev-part">
          <h3>{t.preview}</h3>
          <Preview a={a} />
        </section>
      )}

      {a.text.trim() !== "" && a.rows.length === 0 && <p className="ev-problem">{t.nothing}</p>}
      {a.warnings.map((w) => (
        <p key={w.line} className="ev-problem">
          {t.endBeforeStart(w.line)}
        </p>
      ))}
      {a.removed.length > 0 && (
        <p className="ev-problem">
          {t.removed(a.removed.map((c) => c.name).join(", "))}
          {a.removedLabels > 0 && ` ${t.removedLabels(a.removedLabels)}`}
        </p>
      )}

      <div className="ev-foot">
        <Button variant="main" onClick={a.save} disabled={!a.canSave}>
          {a.talks > 0 ? t.save(a.talks) : t.saveDate}
        </Button>
      </div>
    </>
  );
}

function Preview({ a }: { a: ReturnType<typeof useAgendaImport> }) {
  const t = useT().event.agenda;
  const lang = useLang();
  const titles = a.rows.some(titleOf);
  const dayName = (d: string) =>
    new Intl.DateTimeFormat(lang, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(
      new Date(`${d}T12:00:00Z`),
    );
  return (
    <table className="ev-table">
      <thead>
        <tr>
          <th>{t.time}</th>
          <th>{t.name}</th>
          {titles && <th>{t.title}</th>}
          <th>{t.as}</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {a.rows.map((r, i) => (
          <Fragment key={`${r.line}:${r.start}`}>
            {r.date && r.date !== a.rows[i - 1]?.date && (
              <tr className="ev-table__day">
                <td colSpan={titles ? 5 : 4}>{dayName(r.date)}</td>
              </tr>
            )}
            <Row row={r} a={a} titles={titles} />
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}

/** The title, when it says more than the name does. */
function titleOf(r: AgendaLine): string {
  return r.title && r.title !== (r.speaker ?? r.name) ? r.title : "";
}

function Row({
  row: r,
  a,
  titles,
}: {
  row: AgendaLine;
  a: ReturnType<typeof useAgendaImport>;
  titles: boolean;
}) {
  const t = useT().event.agenda;
  const who = r.speaker ?? r.name;
  const talk = r.kind === "lecture";
  const status = talk && a.statuses.get(r.line);
  return (
    <tr className={talk ? undefined : "is-quiet"}>
      <td className="ev-table__time" title={r.end && r.endGuessed ? t.guessedEnd : t.line(r.line)}>
        {r.start}-{r.end ? `${r.endGuessed ? "~" : ""}${r.end}` : "?"}
      </td>
      <td>{who}</td>
      {titles && <td>{titleOf(r)}</td>}
      <td>
        <Field label={`${t.as}: ${who}`} hideLabel>
          {(props) => (
            <select {...props} value={r.kind} onChange={(e) => a.setKind(r, e.currentTarget.value as RowKind)}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {t.kinds[k]}
                </option>
              ))}
            </select>
          )}
        </Field>
      </td>
      <td className="ev-table__status">
        {status && t.status[status]}
        {talk && a.parallel.has(r.line) && <span title={t.parallelTitle}>{t.parallel}</span>}
      </td>
    </tr>
  );
}
