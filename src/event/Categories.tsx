import { useEffect, useMemo, useRef, useState } from "react";
import { ask } from "@tauri-apps/plugin-dialog";
import { addCategories, newCategoryId, renumber, strip, type OrderedCategory } from "../lib/labels";
import { isStockCategory } from "../lib/templates";
import { useAppState } from "../state/appStore";
import { useT } from "../i18n";
import { Button, IconButton } from "../ui/Button";
import { CommitField } from "../ui/CommitField";
import { Field } from "../ui/Field";
import { Key } from "../ui/Key";
import { EventKind } from "./EventKind";

/** The kind of event and its categories: names, order, new ones. */
export function Categories() {
  const { categoryList, photoLabels, photos, labels, updateEvent, deleteCategory } = useAppState();
  const { event: t, common } = useT();
  const td = t.dialog;
  const [adding, setAdding] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const addInput = useRef<HTMLInputElement>(null);
  /** Place of the category just deleted: its button had the focus. */
  const removedAt = useRef<number | null>(null);
  useEffect(() => {
    if (removedAt.current === null) return;
    const rows = list.current?.children;
    const row = rows?.[Math.min(removedAt.current, rows.length - 1)];
    removedAt.current = null;
    (row?.querySelector<HTMLElement>("button:last-of-type") ?? addInput.current)?.focus();
  }, [categoryList]);

  const counts = useMemo(() => {
    const out = new Map<string, { auto: number; manual: number }>();
    for (const l of photoLabels.flat()) {
      const c = out.get(l.id) ?? { auto: 0, manual: 0 };
      if (l.auto) c.auto++;
      else c.manual++;
      out.set(l.id, c);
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
    updateEvent({ categories: { [c.id]: { ...strip(c), name: name.trim() } } });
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

  const canAdd = adding.trim() !== "" && photos.length > 0;
  function add() {
    if (!canAdd) return;
    const category = { kind: "custom" as const, name: adding.trim(), order: 0 };
    updateEvent({ categories: addCategories(categoryList, [{ id: newCategoryId("c"), category }]) });
    setAdding("");
  }

  return (
    <>
      <EventKind />
      <section className="ev-part">
        <h3>{td.categories}</h3>
        <ol className="ev-cats" ref={list}>
          {categoryList.map((c, k) => {
            const n = counts.get(c.id) ?? { auto: 0, manual: 0 };
            return (
              <li key={c.id} className="ev-cat">
                <span className="ev-cat__key">{c.key && <Key k={`Shift+${c.key}`} />}</span>
                <CommitField
                  label={td.nameTitle}
                  hideLabel
                  title={td.nameTitle}
                  value={c.name}
                  onCommit={(name) => rename(c, name)}
                />
                <span className="ev-cat__kind">{kindOf(c, t.kinds)}</span>
                <span className="ev-cat__count" title={td.counts(n.auto, n.manual)}>
                  {common.photos(n.auto + n.manual)}
                </span>
                <span className="ev-cat__tools">
                  <IconButton icon="up" label={td.moveUp} disabled={k === 0} onClick={() => move(k, -1)} />
                  <IconButton
                    icon="down"
                    label={td.moveDown}
                    disabled={k === categoryList.length - 1}
                    onClick={() => move(k, 1)}
                  />
                  <IconButton
                    icon="close"
                    label={td.removeTitle}
                    onClick={() => void remove(c, k)}
                    // The focus moves to the next one: held Enter must not go on.
                    onKeyDown={(e) => e.repeat && e.key === "Enter" && e.preventDefault()}
                  />
                </span>
              </li>
            );
          })}
        </ol>
      </section>
      <div className="ev-foot ev-add">
        <Field
          ref={addInput}
          label={td.addPlaceholder}
          hideLabel
          value={adding}
          placeholder={td.addPlaceholder}
          onChange={(e) => setAdding(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            add();
          }}
        />
        <Button size="s" outline onClick={add} disabled={!canAdd}>
          {td.add}
        </Button>
      </div>
    </>
  );
}

/** When a talk is, or what a category is for. Says nothing for categories a
 * kind of event made. */
function kindOf(c: OrderedCategory, kinds: Record<OrderedCategory["kind"], string>): string {
  if (c.kind === "lecture" && c.start) {
    const day = c.date ? `${Number(c.date.slice(8))}.${c.date.slice(5, 7)} ` : "";
    return `${day}${c.start}-${c.end ?? "?"}`;
  }
  const stock = isStockCategory(c.id) || c.kind === "partners" || c.kind === "group" || c.kind === "breaks";
  return stock ? "" : kinds[c.kind];
}
