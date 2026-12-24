import { useEffect, useId, useRef, useState } from "react";
import { useAppState } from "../state/appStore";
import { initials, type Label, type OrderedCategory } from "../lib/labels";
import { useT } from "../i18n";
import { Icon } from "./Icon";
import { Modal } from "../ui/Modal";
import "./Labels.css";

/** Small marks on a grid tile: the category's key (or initials), dashed when
 * set by the clock. */
export function LabelBadges({
  labels,
  categories,
  suggested,
}: {
  labels: Label[];
  categories: Map<string, OrderedCategory>;
  /** Faces on a photo suggested for the group: a dashed "?" mark. */
  suggested?: number;
}) {
  const t = useT().event;
  if (!labels.length && suggested === undefined) return null;
  const title = [
    ...labels.map((l) => {
      const name = categories.get(l.id)?.name ?? "";
      return l.auto ? `${name} (${t.badges.auto})` : name;
    }),
    ...(suggested === undefined ? [] : [t.faces.suggest(suggested)]),
  ].join(", ");
  return (
    <span className="grid-badges" title={title}>
      {labels.map((l) => {
        const c = categories.get(l.id);
        if (!c) return null;
        return (
          <span key={l.id} className={`grid-badge ${l.auto ? "is-auto" : ""}`}>
            {c.key ?? initials(c.name)}
          </span>
        );
      })}
      {suggested !== undefined && <span className="grid-badge is-suggested">?</span>}
    </span>
  );
}

/**
 * Every category, to put on the photos or take off (K). Type to filter,
 * Up, Down and Enter to toggle, Esc to close. Stays open for several at once.
 */
export function CategoryPicker({ indices, onClose }: { indices: number[]; onClose: () => void }) {
  const { categoryList, photoLabels, toggleLabel, labelWithName } = useAppState();
  const t = useT().event;
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  useEffect(() => input.current?.focus(), []);

  const q = query.trim().toLowerCase();
  const shown = categoryList.filter((c) => !q || c.name.toLowerCase().includes(q) || String(c.key ?? "") === q);
  // A name no category has yet can be made here, last on the list.
  const canCreate = q !== "" && !/^\d$/.test(q) && !categoryList.some((c) => c.name.trim().toLowerCase() === q);
  const rows = shown.length + (canCreate ? 1 : 0);
  const at = Math.min(active, Math.max(0, rows - 1));
  // The arrows can lead past the end of a long list; the pointer can't.
  const byKey = useRef(false);
  useEffect(() => {
    if (byKey.current) document.getElementById(`${listId}-${at}`)?.scrollIntoView({ block: "nearest" });
    byKey.current = false;
  }, [listId, at]);
  function create() {
    labelWithName(indices, query);
    setQuery("");
    setActive(0);
  }
  const count = (id: string) => indices.filter((i) => photoLabels[i]?.some((l) => l.id === id)).length;

  function onKey(e: React.KeyboardEvent) {
    byKey.current = e.key.startsWith("Arrow");
    if (e.key === "Tab") {
      e.preventDefault(); // the filter is the only field
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive(Math.min(at + 1, rows - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(Math.max(at - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (e.repeat) return;
      if (shown[at]) toggleLabel(indices, shown[at].id);
      else if (canCreate) create();
    }
  }

  return (
    <Modal className="picker" label={t.picker.title(indices.length)} onClose={onClose} onKeyDown={onKey}>
      <div className="picker__title">{t.picker.title(indices.length)}</div>
      <input
        ref={input}
        className="picker__input"
        value={query}
        placeholder={t.picker.placeholder}
        aria-label={t.picker.placeholder}
        role="combobox"
        aria-expanded
        aria-autocomplete="list"
        aria-controls={listId}
        aria-activedescendant={rows > 0 ? `${listId}-${at}` : undefined}
        onChange={(e) => {
          setQuery(e.currentTarget.value);
          setActive(0);
        }}
      />
      <ul id={listId} className="picker__list" role="listbox" aria-label={t.filter.label} aria-multiselectable>
        {rows === 0 && <li className="picker__empty" role="presentation">{t.picker.empty}</li>}
        {shown.map((c, k) => {
          const n = count(c.id);
          const state = n === 0 ? "" : n === indices.length ? <Icon name="check" /> : t.picker.some;
          return (
            <li
              key={c.id}
              id={`${listId}-${k}`}
              role="option"
              aria-selected={n === indices.length && n > 0}
              className={`picker__item ${k === at ? "is-active" : ""} ${n === indices.length && n > 0 ? "is-on" : ""}`}
              onMouseEnter={() => setActive(k)}
              onClick={() => toggleLabel(indices, c.id)}
            >
              <kbd className="picker__key">{c.key ?? ""}</kbd>
              <span className="picker__name">{c.name}</span>
              <span className="picker__kind">{c.kind === "lecture" && t.kinds.lecture}</span>
              <span className="picker__state">{state}</span>
            </li>
          );
        })}
        {canCreate && (
          <li
            id={`${listId}-${shown.length}`}
            role="option"
            aria-selected={false}
            className={`picker__item picker__item--new ${at === shown.length ? "is-active" : ""}`}
            onMouseEnter={() => setActive(shown.length)}
            onClick={create}
          >
            <kbd className="picker__key">+</kbd>
            <span className="picker__name">{t.picker.create(query.trim())}</span>
          </li>
        )}
      </ul>
    </Modal>
  );
}
