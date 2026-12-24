import type { ReactNode } from "react";
import { useT } from "../../../i18n";
import { GRID_BLOCK_GAPS, type GridBlockGap } from "../../../lib/settingsStore";
import { Segmented } from "../../../ui/Segmented";
import { Switch } from "../../../ui/Switch";
import { EARLIER_FILTERS, type EarlierFilter, type Filter } from "./model";
import type { GridState } from "./useGrid";
import "./FilterRow.css";

const MAIN = ["all", "undecided", "kept", "rejected"] as const satisfies readonly Filter[];
type Main = (typeof MAIN)[number];

/** Which photos are shown, and how they are put together. */
export function FilterRow({ grid }: { grid: GridState }) {
  const t = useT();
  const ts = t.grid.show;
  const te = t.event;
  const { filter, category, counts, show, categoryCounts, suggestedCount, settings, updateView } = grid;
  const earlier = EARLIER_FILTERS.filter((f) => counts[f] > 0);
  const isEarlier = (EARLIER_FILTERS as readonly Filter[]).includes(filter);
  const chosen =
    category === "any"
      ? te.filter.label
      : category === "none"
        ? te.filter.none
        : category === "suggested"
          ? te.faces.filter
          : (grid.categories.get(category.id)?.name ?? te.filter.label);
  const blocks = grid.byLecture ? "lecture" : String(settings.view.gridBlocks);

  return (
    <div className="grid-filters">
      <Segmented<Main | "">
        label={ts.label}
        value={isEarlier ? "" : (filter as Main)}
        onChange={(f) => f && show({ filter: f })}
        options={MAIN.map((f) => ({ value: f, label: ts.names[f], count: f === "all" ? undefined : counts[f] }))}
      />
      {earlier.length > 0 && (
        <Choice
          label={ts.earlierTitle}
          value={isEarlier ? filter : ""}
          text={isEarlier ? ts.earlierNames[filter as EarlierFilter] : ts.earlier}
          active={isEarlier}
          onChange={(v) => show({ filter: v ? (v as EarlierFilter) : "all" })}
        >
          <option value="">{ts.earlier}</option>
          {earlier.map((f) => (
            <option key={f} value={f}>
              {`${ts.earlierNames[f]} (${counts[f]})`}
            </option>
          ))}
        </Choice>
      )}
      <Choice
        label={te.filter.label}
        value={typeof category === "object" ? `id:${category.id}` : category}
        text={chosen}
        active={category !== "any"}
        onChange={(v) =>
          show({ category: v.startsWith("id:") ? { id: v.slice(3) } : (v as "any" | "none" | "suggested") })
        }
      >
        <option value="any">{te.filter.any}</option>
        <option value="none">
          {te.filter.none} ({categoryCounts.none})
        </option>
        {suggestedCount > 0 && (
          <option value="suggested">
            {te.faces.filter} ({suggestedCount})
          </option>
        )}
        {[...grid.categories.values()].map((c) => (
          <option key={c.id} value={`id:${c.id}`}>
            {c.key ? `${c.key}. ` : ""}
            {c.name} ({categoryCounts.byId.get(c.id) ?? 0})
          </option>
        ))}
      </Choice>
      <span className="grid-filters__space" />
      <Switch checked={grid.stack} onChange={(on) => updateView({ gridStack: on })} title={ts.burstsTitle(settings.burstGapSec)}>
        {ts.bursts}
      </Switch>
      <Choice
        label={ts.blocksTitle}
        value={blocks}
        text={grid.byLecture ? ts.byLecture : ts.block(settings.view.gridBlocks)}
        onChange={(v) =>
          updateView(
            v === "lecture"
              ? { gridLectures: true }
              : { gridBlocks: Number(v) as GridBlockGap, ...(grid.hasLectures && { gridLectures: false }) },
          )
        }
      >
        {grid.hasLectures && <option value="lecture">{ts.byLecture}</option>}
        {GRID_BLOCK_GAPS.map((g) => (
          <option key={g} value={g}>
            {ts.block(g)}
          </option>
        ))}
      </Choice>
    </div>
  );
}

/** A native list under its own text: alone it would be as wide as its longest
 * option. */
function Choice({
  label,
  value,
  text,
  active,
  onChange,
  children,
}: {
  label: string;
  value: string;
  /** What is chosen, as short as it can be said. */
  text: string;
  /** Something else than the usual is chosen. */
  active?: boolean;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <span className={`grid-filters__choice ${active ? "is-active" : ""}`}>
      <span className="grid-filters__text" aria-hidden>
        {text}
      </span>
      <select
        aria-label={label}
        title={label}
        value={value}
        onChange={(e) => {
          onChange(e.currentTarget.value);
          // The arrows are the photos' again.
          e.currentTarget.blur();
        }}
      >
        {children}
      </select>
    </span>
  );
}
