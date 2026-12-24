import { describeAdjust, isNoAdjust } from "../lib/adjust";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { ask } from "@tauri-apps/plugin-dialog";
import { useAppState } from "../state/appStore";
import { closeEventDialog, openEventDialog, useEventDialog, type EventSection } from "../state/eventDialog";
import {
  addCategories,
  cameraKey,
  missingBuiltins,
  newCategoryId,
  renumber,
  strip,
  type OrderedCategory,
} from "../lib/labels";
import { archiveMeta, exportCategories, planExport, type ArchivePhoto, type ExportReport } from "../lib/export";
import { newJobId } from "../lib/jobs";
import {
  DEFAULT_PATTERN,
  categoryFileName,
  defaultFileName,
  exportSettings,
  patternNumbers,
} from "../lib/naming";
import { cancelExport, clearExport, startExport, useExportJob } from "../state/exportJob";
import { isOnSource, openDestFolder, saveCsv } from "../lib/fs";
import { copyText } from "../lib/clipboard";
import { buildReport, reportCsv, reportText } from "../lib/eventReport";
import { estimatePeople } from "../lib/faces";
import { countFaces, faceCount, useFacesVersion } from "../state/faces";
import { useSettings } from "../state/settings";
import type { MediaMeta } from "../types/photo";
import { JobProgress } from "./JobProgress";
import { formatOffset, parseOffset } from "../lib/clock";
import { agendaDates, commonDate, parseAgenda, planImport, type RowKind } from "../lib/agenda";
import type { Category, EventInfo } from "../lib/event";
import { agendaDay, agendaOn, isStockCategory, TEMPLATE_IDS } from "../lib/templates";
import { useLang, useT } from "../i18n";
import "./SettingsDialog.css";
import { Icon } from "./Icon";
import "./EventDialog.css";

/** Opens the event window (also E in the review). */
export function EventButton() {
  const t = useT().event;
  return (
    <button className="fc-btn" onClick={() => openEventDialog()} title={t.buttonTitle}>
      {t.button}
    </button>
  );
}

const TABS = ["categories", "agenda", "clocks", "export", "report"] as const satisfies readonly EventSection[];

/** The event window: categories, the agenda (and, later, clocks and export). */
export function EventDialog() {
  const section = useEventDialog();
  const { phase, event } = useAppState();
  const tabs = TABS.filter((s) => s !== "agenda" || agendaOn(event.info));
  const t = useT().event;
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const open = section !== null && phase === "review";
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [section, phase]);

  return (
    <dialog ref={ref} className="settings event-dialog" onClose={closeEventDialog}>
      <div className="settings__body">
        <h2>{t.dialog.title}</h2>
        <nav className="ev-tabs grid-filters" role="tablist">
          {tabs.map((s) => (
            <button
              key={s}
              role="tab"
              aria-selected={section === s}
              className={`grid-filter ${section === s ? "is-active" : ""}`}
              onClick={() => openEventDialog(s)}
            >
              {t.tabs[s]}
            </button>
          ))}
        </nav>
        {section === "categories" && <Categories />}
        {section === "agenda" && <Agenda />}
        {section === "clocks" && <Clocks />}
        {section === "export" && <Export />}
        {section === "report" && <Report />}
        <div className="settings__actions">
          <button className="fc-btn" onClick={closeEventDialog}>
            {t.dialog.close}
          </button>
        </div>
      </div>
    </dialog>
  );
}

function Categories() {
  const { event, categoryList, photoLabels, photos, labels, updateEvent, pickTemplate, deleteCategory } =
    useAppState();
  const template = event.info.template;
  const t = useT().event;
  const td = t.dialog;
  const [adding, setAdding] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const addInput = useRef<HTMLInputElement>(null);
  /** Place of the category just deleted: its button had the focus. */
  const removedAt = useRef<number | null>(null);
  useEffect(() => {
    if (removedAt.current === null) return;
    const buttons = list.current?.querySelectorAll<HTMLElement>(".ev-cat__remove") ?? [];
    const next = buttons[Math.min(removedAt.current, buttons.length - 1)] ?? addInput.current;
    removedAt.current = null;
    next?.focus();
  }, [categoryList]);

  const counts = useMemo(() => {
    const out = new Map<string, { auto: number; manual: number }>();
    for (const list of photoLabels) {
      for (const l of list) {
        const c = out.get(l.id) ?? { auto: 0, manual: 0 };
        if (l.auto) c.auto++;
        else c.manual++;
        out.set(l.id, c);
      }
    }
    return out;
  }, [photoLabels]);

  function move(k: number, step: -1 | 1) {
    const next = [...categoryList];
    const j = k + step;
    if (j < 0 || j >= next.length) return;
    [next[k], next[j]] = [next[j], next[k]];
    updateEvent({ categories: renumber(next) });
  }

  function rename(c: OrderedCategory, name: string) {
    const clean = name.trim();
    if (!clean || clean === c.name) return;
    updateEvent({ categories: { [c.id]: { ...strip(c), name: clean } } });
  }

  async function remove(c: OrderedCategory, k: number) {
    // Labels set by hand on any photo of this destination, not just the listed ones.
    const byHand = Object.values(labels).filter((l) => l[c.id] === true).length;
    if (byHand > 0) {
      const ok = await ask(td.removeConfirm(c.name, byHand), { title: "fotocull", kind: "warning" });
      if (!ok) return;
    }
    removedAt.current = k;
    deleteCategory(c.id);
  }

  function add() {
    const name = adding.trim();
    if (!name) return;
    updateEvent({
      categories: addCategories(categoryList, [
        { id: newCategoryId("c"), category: { kind: "custom", name, order: 0 } },
      ]),
    });
    setAdding("");
  }

  const tt = t.templates;
  const agenda = agendaOn(event.info);
  const lectures = categoryList.filter((c) => c.kind === "lecture").length;
  return (
    <section className="ev-section">
      <h3>{tt.label}</h3>
      <div className="ev-templates" role="group" aria-label={tt.label} title={tt.hint}>
        {TEMPLATE_IDS.map((id) => (
          <button
            key={id}
            className={`ev-template ${template === id ? "is-active" : ""}`}
            aria-pressed={template === id}
            onClick={() => pickTemplate(id)}
            disabled={photos.length === 0}
          >
            <strong>{tt.names[id]}</strong>
            <span>{tt.about[id]}</span>
          </button>
        ))}
      </div>
      <div className="ev-agenda-row">
        <label className="settings__choice" title={tt.agendaTitle}>
          <input
            type="checkbox"
            checked={agenda}
            onChange={(e) => updateEvent({ event: { agenda: e.currentTarget.checked } })}
            disabled={photos.length === 0}
          />
          <span>{tt.agenda}</span>
        </label>
        {agenda && (
          <>
            {lectures > 0 && <span className="ev-cat__count">{tt.lectures(lectures)}</span>}
            <button className="fc-btn ev-small" onClick={() => openEventDialog("agenda")}>
              {lectures > 0 ? tt.agendaEdit : tt.agendaPaste}
            </button>
          </>
        )}
      </div>
      <h3>{td.categories}</h3>
      <ol className="ev-cats" ref={list}>
        {categoryList.map((c, k) => {
          const n = counts.get(c.id) ?? { auto: 0, manual: 0 };
          // The kind says nothing for categories an event kind made.
          const stock = isStockCategory(c.id) || c.kind === "partners" || c.kind === "group" || c.kind === "breaks";
          return (
            <li key={c.id} className="ev-cat">
              <kbd className="ev-cat__key">{c.key ? `⇧${c.key}` : ""}</kbd>
              <NameInput value={c.name} title={td.nameTitle} onCommit={(name) => rename(c, name)} />
              <span className="ev-cat__meta" title={td.counts(n.auto, n.manual)}>
                {!stock && (
                  <span className="ev-cat__kind">
                    {c.kind === "lecture" && c.start
                      ? `${c.date ? `${Number(c.date.slice(8))}.${c.date.slice(5, 7)} ` : ""}${c.start}-${c.end ?? "?"}`
                      : t.kinds[c.kind]}
                  </span>
                )}
                <span className="ev-cat__count">{t.report.photos(n.auto + n.manual)}</span>
              </span>
              <span className="ev-cat__tools">
                <button className="fc-btn ev-icon" onClick={() => move(k, -1)} disabled={k === 0} title={td.moveUp}>
                  <Icon name="up" />
                </button>
                <button
                  className="fc-btn ev-icon"
                  onClick={() => move(k, 1)}
                  disabled={k === categoryList.length - 1}
                  title={td.moveDown}
                >
                  <Icon name="down" />
                </button>
                <button
                  className="fc-btn ev-icon ev-cat__remove"
                  onClick={() => void remove(c, k)}
                  // The focus moves to the next one: held Enter must not go on.
                  onKeyDown={(e) => e.repeat && e.key === "Enter" && e.preventDefault()}
                  title={td.removeTitle}
                >
                  <Icon name="close" />
                </button>
              </span>
            </li>
          );
        })}
      </ol>
      <div className="ev-add">
        <input
          ref={addInput}
          className="ev-input"
          value={adding}
          placeholder={td.addPlaceholder}
          onChange={(e) => setAdding(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <button className="fc-btn" onClick={add} disabled={!adding.trim() || photos.length === 0}>
          {td.add}
        </button>
      </div>
    </section>
  );
}

/** A name edited in place, saved on Enter or when leaving the field. */
function NameInput({
  value,
  title,
  onCommit,
  className = "ev-cat__name",
  placeholder,
  allowEmpty,
}: {
  value: string;
  title: string;
  onCommit: (v: string) => void;
  className?: string;
  placeholder?: string;
  /** Empty commits too (back to a default) instead of putting the value back. */
  allowEmpty?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className={`ev-input ${className}`}
      value={draft}
      title={title}
      placeholder={placeholder}
      spellCheck={false}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={() => (draft.trim() || allowEmpty ? draft !== value && onCommit(draft) : setDraft(value))}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          // Esc puts the name back; the next one closes the window.
          if (draft !== value) {
            e.preventDefault();
            setDraft(value);
          }
        }
      }}
    />
  );
}

/** Paste the agenda; lectures become categories, matched to the ones there
 * are so their labels stay. Shows what was recognised before saving. */
function Agenda() {
  const { event, categoryList, photos, labels, updateEvent } = useAppState();
  const lang = useLang();
  const t = useT().event;
  const ta = t.agenda;
  const [text, setText] = useState("");
  const storedDate = event.info.date ?? "";
  const shotDate = useMemo(() => commonDate(photos.map((p) => p.meta?.capturedAt)), [photos]);
  const [date, setDate] = useState(() => storedDate || shotDate || "");
  /** Kinds changed in the preview, per line (and its start, so edits above don't shift them). */
  const [kinds, setKinds] = useState<Record<string, RowKind>>({});

  const parsed = useMemo(() => parseAgenda(text), [text]);
  // A day named in the pasted text is the event's day; the year, when the
  // text has none, from the photos.
  const named = parsed.date;
  useEffect(() => {
    if (!named) return;
    const year = named.year ?? (Number((storedDate || shotDate || "").slice(0, 4)) || new Date().getFullYear());
    setDate(`${year}-${String(named.month).padStart(2, "0")}-${String(named.day).padStart(2, "0")}`);
  }, [named?.day, named?.month, named?.year]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Lines of lectures running at the same time as another. */
  const parallel = useMemo(
    () => new Set(parsed.warnings.flatMap((w) => (w.kind === "overlap" ? [w.line, w.other] : []))),
    [parsed],
  );
  const rowKey = (r: { line: number; start: string }) => `${r.line}:${r.start}`;
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date);
  // Items under different days: each lecture keeps its day.
  const multiDay = new Set(parsed.rows.map((r) => r.day)).size > 1;
  const dates = useMemo(
    () => (multiDay && validDate ? agendaDates(parsed.days, date) : []),
    [multiDay, validDate, parsed, date],
  );
  const rows = useMemo(
    () =>
      parsed.rows.map((r) => ({
        ...r,
        kind: kinds[rowKey(r)] ?? r.kind,
        date: r.day !== undefined ? dates[r.day] : undefined,
      })),
    [parsed, kinds, dates],
  );
  const dayName = (d: string) =>
    new Intl.DateTimeFormat(lang, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(
      new Date(`${d}T12:00:00Z`),
    );
  const plan = useMemo(() => planImport(rows, categoryList), [rows, categoryList]);
  const lectures = rows.filter((r) => r.kind === "lecture");
  const open = lectures.filter((r) => !r.end);
  const removedLabels = useMemo(() => {
    const ids = new Set(plan.remove.map((c) => c.id));
    return Object.values(labels).filter((l) => Object.keys(l).some((id) => ids.has(id))).length;
  }, [plan, labels]);
  const status = (line: number) => {
    const k = plan.keep.find((x) => x.line === line);
    if (k) return k.changed ? ta.status.changed : ta.status.kept;
    return plan.add.some((x) => x.line === line) ? ta.status.added : "";
  };
  const canSave = validDate && (lectures.length > 0 ? open.length === 0 : date !== storedDate);

  function save() {
    if (!canSave) return;
    const delta: { event: { date: string }; categories?: Record<string, Category | null> } = { event: { date } };
    if (lectures.length > 0) {
      // Lectures in order of time, placed among the other categories.
      const base = categoryList.filter((c) => c.kind !== "lecture");
      const all = [
        ...plan.keep.map((k) => ({ id: k.id, category: k.category })),
        ...plan.add.map((a) => ({ id: newCategoryId("l"), category: a.category })),
      ].sort((a, b) =>
        `${a.category.date ?? ""}${a.category.start ?? ""}`.localeCompare(`${b.category.date ?? ""}${b.category.start ?? ""}`),
      );
      const categories: Record<string, Category | null> = addCategories(base, all);
      for (const c of plan.remove) categories[c.id] = null;
      delta.categories = categories;
    }
    updateEvent(delta);
    setText("");
    setKinds({});
    openEventDialog("categories");
  }

  const lineOf = (n: number) => ta.line(n);
  return (
    <section className="ev-section">
      <label className="ev-row" title={ta.dateTitle}>
        <span className="ev-row__label">{ta.date}</span>
        <input className="ev-input" type="date" value={date} onChange={(e) => setDate(e.currentTarget.value)} />
      </label>
      <h3>{ta.text}</h3>
      <textarea
        className="ev-input ev-agenda"
        rows={8}
        value={text}
        placeholder={ta.placeholder}
        spellCheck={false}
        onChange={(e) => setText(e.currentTarget.value)}
      />

      {rows.length > 0 && (
        <>
          <h3>{ta.preview}</h3>
          <table className="ev-table">
            <thead>
              <tr>
                <th>{ta.time}</th>
                <th>{ta.name}</th>
                <th>{ta.title}</th>
                <th>{ta.as}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <Fragment key={r.line}>
                {r.date && r.date !== rows[i - 1]?.date && (
                  <tr className="ev-day">
                    <td colSpan={5}>{dayName(r.date)}</td>
                  </tr>
                )}
                <tr className={r.kind === "lecture" ? "" : "is-muted"}>
                  <td className="ev-mono" title={lineOf(r.line)}>
                    {r.start}-{r.end ? (r.endGuessed ? <span title={ta.guessedEnd}>~{r.end}</span> : r.end) : "?"}
                  </td>
                  <td>{r.speaker ?? r.name}</td>
                  <td>{r.title && r.title !== (r.speaker ?? r.name) ? r.title : ""}</td>
                  <td>
                    <select
                      className="ev-input"
                      value={r.kind}
                      onChange={(e) => {
                        const kind = e.currentTarget.value as RowKind;
                        setKinds((k) => ({ ...k, [rowKey(r)]: kind }));
                      }}
                    >
                      {(["lecture", "break", "skip"] as const).map((k) => (
                        <option key={k} value={k}>
                          {ta.kinds[k]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="ev-status">
                    {r.kind === "lecture" && parallel.has(r.line) && (
                      <span className="ev-tag" title={ta.parallelTitle}>
                        {ta.parallel}
                      </span>
                    )}{" "}
                    {r.kind === "lecture" ? status(r.line) : ""}
                  </td>
                </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </>
      )}

      {parsed.warnings.some((w) => w.kind !== "overlap") && (
        <ul className="ev-notes is-warn">
          {parsed.warnings.map((w, i) =>
            w.kind === "overlap" ? null : (
              <li key={i}>{ta.endBeforeStart(w.line)}</li>
            ),
          )}
        </ul>
      )}
      {text.trim() !== "" && rows.length === 0 && <p className="ev-notes is-warn">{ta.nothing}</p>}
      {lectures.length > 0 && plan.remove.length > 0 && (
        <p className="ev-notes is-warn">
          {ta.removed(plan.remove.map((c) => c.name).join(", "))}
          {removedLabels > 0 && ` ${ta.removedLabels(removedLabels)}`}
        </p>
      )}

      <div className="ev-add">
        <span />
        <button className="fc-btn fc-btn--primary" onClick={save} disabled={!canSave}>
          {lectures.length > 0 ? ta.save(lectures.length) : ta.saveDate}
        </button>
      </div>
    </section>
  );
}

/** Every camera in the photos (and any with an offset saved), with its offset. */
function Clocks() {
  const { event, photos, updateEvent } = useAppState();
  const t = useT().event;
  const cameras = useMemo(() => {
    const out = new Map<string, { model?: string; serial?: string; count: number }>();
    for (const p of photos) {
      if (!p.meta?.capturedAt) continue;
      const key = cameraKey(p.meta);
      const c = out.get(key) ?? { model: p.meta.model ?? undefined, serial: p.meta.serial ?? undefined, count: 0 };
      c.count++;
      out.set(key, c);
    }
    for (const [key, clock] of Object.entries(event.clocks)) {
      if (!out.has(key)) out.set(key, { model: clock.model, serial: clock.serial, count: 0 });
    }
    return [...out.entries()].sort((a, b) => b[1].count - a[1].count);
  }, [photos, event.clocks]);

  function set(key: string, info: { model?: string; serial?: string }, text: string) {
    const v = text.trim() ? parseOffset(text) : 0;
    if (v === undefined) return false;
    const clock = v === 0 ? null : { offsetSec: v, ...(info.model ? { model: info.model } : {}), ...(info.serial ? { serial: info.serial } : {}) };
    updateEvent({ clocks: { [key]: clock } });
    return true;
  }

  return (
    <section className="ev-section">
      <p className="ev-hint">{t.clocks.hint}</p>
      {cameras.length === 0 ? (
        <p className="ev-hint">{t.clocks.none}</p>
      ) : (
        <ol className="ev-cats">
          {cameras.map(([key, c]) => {
            const offset = event.clocks[key]?.offsetSec ?? 0;
            return (
              <li key={key} className="ev-cat ev-clock">
                <span>
                  {c.model?.trim() || t.clock.unknown}
                  {c.serial && <span className="ev-cat__kind"> {t.clock.serial(c.serial)}</span>}
                </span>
                <span className="ev-cat__count">{t.clocks.photos(c.count)}</span>
                <OffsetInput
                  value={offset === 0 ? "" : formatOffset(offset)}
                  placeholder={t.clocks.placeholder}
                  title={t.clocks.offsetTitle}
                  onCommit={(text) => set(key, c, text)}
                />
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/** An offset edited in place, saved on Enter or when leaving the field;
 * something that isn't one goes back to the saved value. */
function OffsetInput({
  value,
  placeholder,
  title,
  onCommit,
}: {
  value: string;
  placeholder: string;
  title: string;
  onCommit: (v: string) => boolean;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className="ev-input ev-mono ev-offset"
      value={draft}
      placeholder={placeholder}
      title={title}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={() => {
        if (draft !== value && !onCommit(draft)) setDraft(value);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
    />
  );
}

/** The destination's archive with EXIF, read when a tab opens (the backend
 * keeps what it read, so the next tab is quick). */
function useArchive() {
  const { destDir, photos } = useAppState();
  const [archive, setArchive] = useState<ArchivePhoto[]>();
  const [error, setError] = useState<string>();
  const scanMeta = useMemo(() => {
    const m = new Map<string, MediaMeta | null | undefined>();
    for (const p of photos) if (p.hash && p.meta) m.set(p.hash, p.meta);
    return m;
  }, [photos]);
  useEffect(() => {
    if (!destDir) return;
    let live = true;
    archiveMeta(destDir, [...scanMeta.keys()])
      .then((a) => live && setArchive(a))
      .catch((e) => live && setError(String(e)));
    return () => {
      live = false;
    };
    // Read once per opening; labels and clocks only re-plan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destDir]);
  return { archive, scanMeta, error };
}

/** What the category folders get, from the archive and the labels. */
function usePlan(archive: ArchivePhoto[] | undefined, scanMeta: ReadonlyMap<string, MediaMeta | null | undefined>) {
  const { labels, categoryList, event } = useAppState();
  const { pattern, ascii } = exportSettings(event.info);
  const cats = useMemo(() => Object.fromEntries(categoryList.map((c) => [c.id, c])), [categoryList]);
  return useMemo(
    () =>
      archive &&
      planExport(archive, scanMeta, labels, cats, event.clocks, agendaDay(event.info), { pattern, ascii }, event),
    [archive, scanMeta, labels, cats, event, pattern, ascii],
  );
}

/** The dry run that says what an export would change. */
type Check = { kind: "checking" } | { kind: "idle"; dry?: ExportReport };

/** Export the archive into `export/<category>/{web,full}/`: the settings, a
 * dry run whenever they change, then the job (it runs on when the window
 * closes; the grid header shows it). */
function Export() {
  const { destDir, categoryList, event, updateEvent } = useAppState();
  const t = useT();
  const tx = t.event.export;
  const job = useExportJob();
  const { archive, scanMeta, error: readError } = useArchive();
  const plan = usePlan(archive, scanMeta);
  const ownAdjusted = plan?.items.filter((i) => !isNoAdjust(event.photoAdjust[i.hash])).length ?? 0;
  const [check, setCheck] = useState<Check>({ kind: "idle" });
  const [error, setError] = useState<string | undefined>();
  const { full, web, pattern, ascii } = exportSettings(event.info);
  const variants = useMemo(() => ({ full, web }), [full, web]);

  // A dry run whenever what would be written changes (not while exporting).
  const running = job.kind === "running";
  const runningRef = useRef(running);
  runningRef.current = running;
  useEffect(() => {
    if (!destDir || !plan || runningRef.current || (!full && !web)) return;
    let live = true;
    // The last result no longer holds.
    setCheck({ kind: "checking" });
    const timer = setTimeout(() => {
      if (runningRef.current) return setCheck({ kind: "idle" });
      exportCategories(destDir, newJobId("export"), plan.items, variants, true)
        .then((dry) => live && setCheck({ kind: "idle", dry }))
        .catch((e) => live && (setError(String(e)), setCheck({ kind: "idle" })));
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [destDir, plan, variants, full, web]);

  function setSetting(patch: { [K in keyof EventInfo]?: EventInfo[K] | null }) {
    clearExport();
    updateEvent({ event: patch });
  }

  function setFileName(c: OrderedCategory, typed: string) {
    const clean = typed.trim();
    const fileName = clean && clean !== defaultFileName(c) ? clean : undefined;
    if (fileName === c.fileName) return;
    clearExport();
    updateEvent({ categories: { [c.id]: { ...strip(c), fileName } } });
  }

  async function run() {
    if (!destDir || !plan) return;
    // Built-ins get their name saved, so every computer makes the same folder.
    const builtins = missingBuiltins(event.categories, t.event.builtin, event.info.template);
    if (Object.keys(builtins).length) updateEvent({ categories: builtins });
    setError(undefined);
    await startExport(destDir, plan.items, variants);
  }

  const busy = !plan || check.kind !== "idle" || running;
  const shown = categoryList.filter((c) => plan?.counts[c.id]);
  return (
    <section className="ev-section">
      <p className="ev-hint" title={tx.hint}>
        {tx.summary}
      </p>
      <div className="ev-export-opts">
        <label className="ev-check">
          <input
            type="checkbox"
            checked={web}
            disabled={running}
            onChange={(e) => setSetting({ exportWeb: e.currentTarget.checked ? null : false })}
          />
          {tx.web}
        </label>
        <label className="ev-check">
          <input
            type="checkbox"
            checked={full}
            disabled={running}
            onChange={(e) => setSetting({ exportFull: e.currentTarget.checked ? null : false })}
          />
          {tx.full}
        </label>
      </div>
      <div className="ev-export-opts">
        <label className="ev-check">
          {tx.pattern}
          <NameInput
            className="ev-pattern"
            value={pattern}
            title={tx.tokens}
            placeholder={DEFAULT_PATTERN}
            allowEmpty
            onCommit={(v) => setSetting({ exportPattern: v.trim() && v.trim() !== DEFAULT_PATTERN ? v.trim() : null })}
          />
        </label>
        <label className="ev-check">
          <input
            type="checkbox"
            checked={ascii}
            disabled={running}
            onChange={(e) => setSetting({ exportAscii: e.currentTarget.checked ? null : false })}
          />
          {tx.ascii}
        </label>
      </div>
      {!patternNumbers(pattern) && <p className="ev-notes is-warn">{tx.noNumber}</p>}
      {!full && !web && <p className="ev-notes is-warn">{tx.noVariant}</p>}
      {!archive && !readError && <p className="ev-hint">{tx.reading}</p>}
      {plan && plan.items.length === 0 && <p className="ev-hint">{tx.empty}</p>}
      {shown.length > 0 && (
        <ol className="ev-cats">
          {shown.map((c) => {
            const [first, last] = plan!.names[c.id];
            return (
              <li key={c.id} className="ev-cat ev-export">
                <span className="ev-mono ev-export__folder" title={`export/${c.name}/`}>
                  export/{c.name}/
                </span>
                <NameInput
                  className="ev-export__name"
                  value={categoryFileName(c)}
                  title={tx.nameTitle}
                  placeholder={defaultFileName(c)}
                  allowEmpty
                  onCommit={(v) => setFileName(c, v)}
                />
                <span
                  className="ev-mono ev-export__files"
                  title={first === last ? `${first}.jpg` : `${first}.jpg … ${last}.jpg`}
                >
                  {first}.jpg{first !== last && " …"}
                </span>
                <span>
                  {event.adjust[c.id] && (
                    <span className="ev-export__adjust" title={describeAdjust(event.adjust[c.id], t.event.adjust)}>
                      {t.event.adjust.inExport}
                      <button
                        className="ev-export__unadjust"
                        onClick={() => updateEvent({ adjust: { [c.id]: null } })}
                        title={t.event.adjust.inExportRemove}
                        aria-label={t.event.adjust.inExportRemove}
                      >
                        <Icon name="close" />
                      </button>
                    </span>
                  )}
                </span>
                <span className="ev-cat__count">{t.event.clocks.photos(plan!.counts[c.id])}</span>
              </li>
            );
          })}
        </ol>
      )}
      {ownAdjusted > 0 && <p className="ev-hint">{t.event.adjust.ownPhotos(ownAdjusted)}</p>}
      {plan && (plan.notCopied > 0 || plan.rawOnly > 0) && (
        <ul className="ev-notes">
          {plan.notCopied > 0 && <li>{tx.notCopied(plan.notCopied)}</li>}
          {plan.rawOnly > 0 && <li>{tx.rawOnly(plan.rawOnly)}</li>}
        </ul>
      )}
      {job.kind === "done" ? (
        <Outcome report={job.report} />
      ) : (
        check.kind === "idle" && check.dry && !running && <Outcome report={check.dry} dry />
      )}
      {job.kind === "failed" && <p className="ev-notes is-warn">{job.error}</p>}
      {(error ?? readError) && <p className="ev-notes is-warn">{error ?? readError}</p>}
      {job.kind === "running" && (
        <JobProgress
          key={job.jobId}
          label={tx.progress}
          done={job.progress?.done ?? 0}
          total={job.progress?.total ?? 0}
          bytesDone={job.progress?.bytesDone}
          bytesTotal={job.progress?.bytesTotal}
          current={job.progress?.current}
          cancelling={job.cancelling}
          onCancel={cancelExport}
        />
      )}
      <div className="ev-add">
        <span className="ev-actions">
          <button className="fc-btn" onClick={() => void openDestFolder("export").catch((e) => setError(String(e)))}>
            {tx.open}
          </button>
          <button
            className="fc-btn"
            title={tx.retouchHint}
            onClick={() => void openDestFolder("retouched").catch((e) => setError(String(e)))}
          >
            {tx.openRetouched}
          </button>
        </span>
        <button
          className="fc-btn fc-btn--primary"
          onClick={() => void run()}
          disabled={busy || !plan || (!full && !web)}
        >
          {tx.run}
        </button>
      </div>
    </section>
  );
}

/** Numbers for the event's write-up, to copy as text or save as CSV. */
function Report() {
  const { categoryList, event, photos } = useAppState();
  const { settings } = useSettings();
  const t = useT();
  const tr = t.event.report;
  const { archive, scanMeta, error } = useArchive();
  const plan = usePlan(archive, scanMeta);
  const [status, setStatus] = useState<{ text: string; warn?: boolean }>();
  const words = useMemo(() => ({ ...tr, kinds: t.event.kinds }), [tr, t.event.kinds]);

  // People: the most faces on one archived photo. Photos copied from another
  // computer get counted from the archive's JPG.
  const withJpg = useMemo(() => archive?.filter((a) => a.jpg && a.present) ?? [], [archive]);
  useEffect(() => {
    if (!settings.detectFaces || !withJpg.length) return;
    const onCard = new Map(photos.flatMap((p) => (p.hash && p.jpgPath ? [[p.hash, p.jpgPath] as const] : [])));
    countFaces(withJpg.map((a) => ({ hash: a.hash, path: onCard.get(a.hash) })));
  }, [withJpg, photos, settings.detectFaces]);
  const facesVersion = useFacesVersion();
  const estimate = useMemo(
    () => (settings.detectFaces ? estimatePeople(withJpg.map((a) => a.hash), faceCount) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [withJpg, settings.detectFaces, facesVersion],
  );
  const counted = useMemo(
    () => withJpg.filter((a) => faceCount(a.hash) !== undefined).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [withJpg, facesVersion],
  );
  const people = useMemo(() => {
    if (!settings.detectFaces) return undefined;
    if (!estimate) return null;
    const jpg = withJpg.find((a) => a.hash === estimate.hash)?.jpg;
    return { count: estimate.count, file: jpg?.split(/[\\/]/).pop() };
  }, [settings.detectFaces, estimate, withJpg]);

  const report = useMemo(
    () => plan && archive && buildReport(plan, archive.length, categoryList, event.info.date, people),
    [plan, archive, categoryList, event.info.date, people],
  );
  const text = report && reportText(report, words);

  async function save() {
    if (!report) return;
    try {
      const path = await saveCsv(tr.fileName(event.info.date), reportCsv(report, words));
      if (path) setStatus({ text: tr.saved(path) });
    } catch (e) {
      setStatus({ text: isOnSource(e) ? tr.onSource : String(e), warn: true });
    }
  }

  return (
    <section className="ev-section">
      {!archive && !error && <p className="ev-hint">{t.event.export.reading}</p>}
      {text && <pre className="ev-report">{text}</pre>}
      {report?.people !== undefined && (
        <p className="ev-hint">
          {tr.people}: {tr.peopleNote}.
          {counted < withJpg.length && <> {tr.peopleCounting(counted, withJpg.length)}</>}
        </p>
      )}
      {status && <p className={`ev-notes ${status.warn ? "is-warn" : ""}`}>{status.text}</p>}
      {error && <p className="ev-notes is-warn">{error}</p>}
      <div className="ev-add">
        <span />
        <span className="ev-actions">
          <button
            className="fc-btn"
            disabled={!text}
            onClick={() =>
              text &&
              void copyText(text).then(
                () => setStatus({ text: tr.copied }),
                (e) => setStatus({ text: String(e), warn: true }),
              )
            }
          >
            {tr.copy}
          </button>
          <button className="fc-btn fc-btn--primary" disabled={!report} onClick={() => void save()}>
            {tr.save}
          </button>
        </span>
      </div>
    </section>
  );
}

function Outcome({ report, dry }: { report: ExportReport; dry?: boolean }) {
  const tx = useT().event.export;
  const warn = report.errors.length > 0;
  return (
    <div className={`ev-notes ${warn ? "is-warn" : ""}`}>
      {dry
        ? tx.plan(report.added, report.renamed, report.removed, report.kept)
        : tx.done(report.added, report.renamed, report.removed)}
      {report.missing > 0 && <> {tx.missing(report.missing)}</>}
      {report.changed > 0 && <> {tx.changed(report.changed)}</>}
      {report.foreign > 0 && <> {tx.foreign(report.foreign)}</>}
      {report.cancelled && <> {tx.cancelled}</>}
      {report.retouched > 0 && <> {tx.retouched(report.retouched)}</>}
      <FileList title={tx.unmatched(report.unmatched.length)} files={report.unmatched} />
      <FileList title={tx.older(report.older.length)} files={report.older} />
      {warn && (
        <>
          {" "}
          {tx.errors(report.errors.length)}
          <ul>
            {report.errors.slice(0, 8).map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Up to eight files of `retouched/` under a line saying what they are. */
function FileList({ title, files }: { title: string; files: string[] }) {
  if (!files.length) return null;
  return (
    <>
      {" "}
      {title}
      <ul>
        {files.slice(0, 8).map((f) => (
          <li key={f} className="ev-mono">
            {f}
          </li>
        ))}
        {files.length > 8 && <li>…</li>}
      </ul>
    </>
  );
}
