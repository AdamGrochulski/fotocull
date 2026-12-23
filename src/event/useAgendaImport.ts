import { useEffect, useMemo, useState } from "react";
import { agendaDates, commonDate, parseAgenda, planImport, type RowKind } from "../lib/agenda";
import type { Category } from "../lib/event";
import { addCategories, newCategoryId } from "../lib/labels";
import { useAppState } from "../state/appStore";

const rowKey = (r: { line: number; start: string }) => `${r.line}:${r.start}`;
const pad = (n: number) => String(n).padStart(2, "0");

/** Pasted agenda text: what was recognised in it, and what saving it would
 * do to the talks there are (matched, so their labels stay). */
export function useAgendaImport(onSaved: () => void) {
  const { event, categoryList, photos, labels, updateEvent } = useAppState();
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
    setDate(`${year}-${pad(named.month)}-${pad(named.day)}`);
  }, [named?.day, named?.month, named?.year]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Lines of talks running at the same time as another. */
  const parallel = useMemo(
    () => new Set(parsed.warnings.flatMap((w) => (w.kind === "overlap" ? [w.line, w.other] : []))),
    [parsed],
  );
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date);
  // Items under different days: each talk keeps its day.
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
  const plan = useMemo(() => planImport(rows, categoryList), [rows, categoryList]);
  const talks = rows.filter((r) => r.kind === "lecture");
  const removedLabels = useMemo(() => {
    const ids = new Set(plan.remove.map((c) => c.id));
    return Object.values(labels).filter((l) => Object.keys(l).some((id) => ids.has(id))).length;
  }, [plan, labels]);
  const statuses = useMemo(() => {
    const out = new Map<number, "added" | "kept" | "changed">();
    for (const k of plan.keep) out.set(k.line, k.changed ? "changed" : "kept");
    for (const a of plan.add) out.set(a.line, "added");
    return out;
  }, [plan]);
  const canSave = validDate && (talks.length > 0 ? talks.every((r) => r.end) : date !== storedDate);

  function save() {
    if (!canSave) return;
    const delta: { event: { date: string }; categories?: Record<string, Category | null> } = { event: { date } };
    if (talks.length > 0) {
      // Talks in order of time, placed among the other categories.
      const when = (c: Category) => `${c.date ?? ""}${c.start ?? ""}`;
      const all = [
        ...plan.keep.map((k) => ({ id: k.id, category: k.category })),
        ...plan.add.map((a) => ({ id: newCategoryId("l"), category: a.category })),
      ].sort((a, b) => when(a.category).localeCompare(when(b.category)));
      const categories: Record<string, Category | null> = addCategories(
        categoryList.filter((c) => c.kind !== "lecture"),
        all,
      );
      for (const c of plan.remove) categories[c.id] = null;
      delta.categories = categories;
    }
    updateEvent(delta);
    setText("");
    setKinds({});
    onSaved();
  }

  return {
    text,
    setText,
    date,
    setDate,
    rows,
    setKind: (row: AgendaLine, kind: RowKind) => setKinds((k) => ({ ...k, [rowKey(row)]: kind })),
    parallel,
    statuses,
    talks: talks.length,
    warnings: parsed.warnings.filter((w) => w.kind !== "overlap"),
    /** Talks no longer in the agenda, and how many photos have them by hand. */
    removed: talks.length > 0 ? plan.remove : [],
    removedLabels,
    canSave,
    save,
  };
}

export type AgendaLine = ReturnType<typeof parseAgenda>["rows"][number] & { date?: string };
