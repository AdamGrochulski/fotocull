import { useEffect, useMemo, useRef, useState } from "react";
import { ask } from "@tauri-apps/plugin-dialog";
import { useAppState } from "../state/appStore";
import { closeEventDialog, openEventDialog, useEventDialog } from "../state/eventDialog";
import { addCategories, renumber, strip, type OrderedCategory } from "../lib/labels";
import { useT } from "../i18n";
import "./SettingsDialog.css";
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

/** A new id for a category: random, so renaming never loses its labels. */
export function newCategoryId(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rand}`;
}

/** The event window: categories (and, later, agenda, clocks and export). */
export function EventDialog() {
  const section = useEventDialog();
  const { phase } = useAppState();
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
        {section && <Categories />}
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
  const { categoryList, photoLabels, photos, labels, updateEvent } = useAppState();
  const t = useT().event;
  const td = t.dialog;
  const [adding, setAdding] = useState("");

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

  async function remove(c: OrderedCategory) {
    // Labels set by hand on any photo of this destination, not just the listed ones.
    const byHand = Object.values(labels).filter((l) => l[c.id] === true).length;
    if (byHand > 0) {
      const ok = await ask(td.removeConfirm(c.name, byHand), { title: "fotocull", kind: "warning" });
      if (!ok) return;
    }
    updateEvent({ categories: { [c.id]: null } });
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

  return (
    <section className="ev-section">
      <h3>{td.categories}</h3>
      <p className="ev-hint">{td.categoriesHint}</p>
      <ol className="ev-cats">
        {categoryList.map((c, k) => {
          const n = counts.get(c.id) ?? { auto: 0, manual: 0 };
          const builtin = c.kind === "partners" || c.kind === "group" || c.kind === "breaks";
          return (
            <li key={c.id} className="ev-cat">
              <kbd className="ev-cat__key">{c.key ? `⇧${c.key}` : ""}</kbd>
              <NameInput value={c.name} title={td.nameTitle} onCommit={(name) => rename(c, name)} />
              <span className="ev-cat__kind">
                {t.kinds[c.kind]}
                {c.kind === "lecture" && c.start ? ` ${c.start}-${c.end ?? "?"}` : ""}
              </span>
              <span className="ev-cat__count">{td.counts(n.auto, n.manual)}</span>
              <span className="ev-cat__tools">
                <button className="fc-btn ev-icon" onClick={() => move(k, -1)} disabled={k === 0} title={td.moveUp}>
                  ↑
                </button>
                <button
                  className="fc-btn ev-icon"
                  onClick={() => move(k, 1)}
                  disabled={k === categoryList.length - 1}
                  title={td.moveDown}
                >
                  ↓
                </button>
                <button
                  className="fc-btn ev-icon"
                  onClick={() => void remove(c)}
                  disabled={builtin}
                  title={builtin ? td.builtinTitle : td.removeTitle}
                >
                  ×
                </button>
              </span>
            </li>
          );
        })}
      </ol>
      <div className="ev-add">
        <input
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
function NameInput({ value, title, onCommit }: { value: string; title: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className="ev-input ev-cat__name"
      value={draft}
      title={title}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={() => (draft.trim() ? onCommit(draft) : setDraft(value))}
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
