import { useEffect, useMemo, useRef, useState } from "react";
import { useAppState } from "../state/appStore";
import { useSettings } from "../state/settings";
import { useFaces } from "../state/faces";
import { resetAutoPatch, initials, type Label, type OrderedCategory } from "../lib/labels";
import { isStockCategory } from "../lib/templates";
import { useT } from "../i18n";
import { Icon } from "./Icon";
import "./Labels.css";

/** A photo's categories as chips: dashed ones come from the clock, solid ones
 * were set by hand. Click one to take it off. */
export function LabelChips({ index, onAdd }: { index: number; onAdd: () => void }) {
  const { photos, labels, photoLabels, categoryList, event, toggleLabel, resetLabels } = useAppState();
  const t = useT().event;
  const byId = useMemo(() => new Map(categoryList.map((c) => [c.id, c])), [categoryList]);
  const hash = photos[index]?.hash;
  if (!hash) return null;
  const list = photoLabels[index] ?? [];
  const canReset = Object.keys(resetAutoPatch(labels[hash], event.categories)).length > 0;
  return (
    <span className="labels" aria-label={t.chips.label}>
      {list.map((l) => {
        const c = byId.get(l.id);
        if (!c) return null;
        return (
          <button
            key={l.id}
            className={`label-chip ${l.auto ? "is-auto" : ""}`}
            onClick={() => toggleLabel([index], l.id)}
            title={l.auto ? t.chips.autoTitle(c.name) : t.chips.manualTitle(c.name)}
          >
            {c.key && <kbd>{c.key}</kbd>}
            <span className="label-chip__name">{c.name}</span>
          </button>
        );
      })}
      {canReset && (
        <button className="label-chip is-reset" onClick={() => resetLabels([index])} title={t.chips.resetAutoTitle}>
          <Icon name="reset" /> {t.chips.resetAuto}
        </button>
      )}
      <button className="label-add" onClick={onAdd} title={t.chips.addTitle}>
        {t.chips.add}
      </button>
    </span>
  );
}

/** The photo's face count, or the "Group?" suggestion with yes and no. */
export function FaceChips({ index }: { index: number }) {
  const { photos, groupSuggested, acceptGroup, dismissGroup } = useAppState();
  const { settings } = useSettings();
  const t = useT().event.faces;
  const boxes = useFaces(photos[index]?.hash);
  if (!settings.detectFaces || !boxes?.length) return null;
  if (!groupSuggested[index]) {
    return (
      <span className="face-count" title={t.countTitle}>
        {t.count(boxes.length)}
      </span>
    );
  }
  return (
    <span className="face-suggest" title={`${t.suggestTitle} ${t.countTitle}`}>
      <span>{t.suggest(boxes.length)}</span>
      <button className="face-suggest__btn" onClick={() => acceptGroup([index])} title={t.acceptTitle}>
        {t.accept}
      </button>
      <button className="face-suggest__btn" onClick={() => dismissGroup([index])} title={t.dismissTitle}>
        {t.dismiss}
      </button>
    </span>
  );
}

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
 * ↑/↓ and Enter to toggle, Esc to close. Stays open for several at once.
 */
export function CategoryPicker({ indices, onClose }: { indices: number[]; onClose: () => void }) {
  const { categoryList, photoLabels, toggleLabel, labelWithName } = useAppState();
  const t = useT().event;
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  const q = query.trim().toLowerCase();
  const shown = categoryList.filter((c) => !q || c.name.toLowerCase().includes(q) || String(c.key ?? "") === q);
  // A name no category has yet can be made here, last on the list.
  const canCreate = q !== "" && !/^\d$/.test(q) && !categoryList.some((c) => c.name.trim().toLowerCase() === q);
  const rows = shown.length + (canCreate ? 1 : 0);
  const at = Math.min(active, Math.max(0, rows - 1));
  function create() {
    labelWithName(indices, query);
    setQuery("");
    setActive(0);
  }
  const count = (id: string) => indices.filter((i) => photoLabels[i]?.some((l) => l.id === id)).length;

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive(Math.min(at + 1, rows - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(Math.max(at - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (shown[at]) toggleLabel(indices, shown[at].id);
      else if (canCreate) create();
    }
  }

  return (
    <div className="picker-backdrop" onMouseDown={onClose}>
      <div
        className="picker"
        role="dialog"
        aria-label={t.picker.title(indices.length)}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKey}
      >
        <div className="picker__title">{t.picker.title(indices.length)}</div>
        <input
          ref={input}
          className="picker__input"
          value={query}
          placeholder={t.picker.placeholder}
          onChange={(e) => {
            setQuery(e.currentTarget.value);
            setActive(0);
          }}
        />
        <ul className="picker__list" role="listbox">
          {rows === 0 && <li className="picker__empty">{t.picker.empty}</li>}
          {shown.map((c, k) => {
            const n = count(c.id);
            const state = n === 0 ? "" : n === indices.length ? <Icon name="check" /> : t.picker.some;
            return (
              <li
                key={c.id}
                role="option"
                aria-selected={k === at}
                className={`picker__item ${k === at ? "is-active" : ""} ${n === indices.length && n > 0 ? "is-on" : ""}`}
                onMouseEnter={() => setActive(k)}
                // Keep typing in the filter after a click.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => toggleLabel(indices, c.id)}
              >
                <kbd className="picker__key">{c.key ?? ""}</kbd>
                <span className="picker__name">{c.name}</span>
                <span className="picker__kind">{c.kind === "custom" && isStockCategory(c.id) ? "" : t.kinds[c.kind]}</span>
                <span className="picker__state">{state}</span>
              </li>
            );
          })}
          {canCreate && (
            <li
              role="option"
              aria-selected={at === shown.length}
              className={`picker__item picker__item--new ${at === shown.length ? "is-active" : ""}`}
              onMouseEnter={() => setActive(shown.length)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={create}
            >
              <kbd className="picker__key">+</kbd>
              <span className="picker__name">{t.picker.create(query.trim())}</span>
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}
