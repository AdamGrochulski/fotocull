import { useEffect, useMemo, useRef } from "react";
import { CategoryPicker } from "../../../components/Labels";
import { useT } from "../../../i18n";
import { BottomBar, TopTools } from "../../../shell/slots";
import { Button } from "../../../ui/Button";
import { PhotoRows } from "../../../ui/PhotoRows";
import { FilterRow } from "./FilterRow";
import { GridBar } from "./GridBar";
import { EARLIER_FILTERS, type Item } from "./model";
import { NameField } from "./NameField";
import { SectionHead } from "./SectionHead";
import { daysOf } from "./sections";
import { Tile, type TileActions, type TileData } from "./Tile";
import { useGrid, usePictures, type GridState } from "./useGrid";
import { useGridActions } from "./useGridActions";
import { useGridKeys } from "./useGridKeys";
import { usePhotoWords } from "./words";
import "./Grid.css";

/** Room under a picture for the decision. */
const FOOT = 5;

/**
 * Step 2 as a grid: all photos in rows, by lecture or block, to look them over
 * and decide on many at once. What is done goes to the selection, or without
 * one to the current photo; both are in the bottom bar.
 */
export function Grid() {
  const t = useT().grid;
  const grid = useGrid();
  const { app, sections, parts, at, selectedSet, rows } = grid;
  const actions = useGridActions(grid);
  useGridKeys(grid, actions);
  const { ratio, onVisible } = usePictures(app.photos);
  const words = usePhotoWords();

  // The name typed was for the photos marked then.
  const { stopNaming } = actions;
  const about = grid.targets.join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(stopNaming, [about]);

  const { photos, decisions, photoLabels, groupSuggested } = app;
  const { statuses, filter, category, categories } = grid;
  const data = useMemo((): TileData => {
    const chosen = typeof category === "object" ? category.id : undefined;
    return {
      photos,
      decisions,
      statuses,
      filter,
      photoLabels,
      suggested: groupSuggested,
      categories,
      words,
      // Those given by the time are the same for a whole lecture.
      tellsLabel: (it, l) => !l.auto && l.id !== chosen && (!parts || parts.parts[parts.of[it.index]]?.category !== l.id),
    };
  }, [photos, decisions, statuses, filter, photoLabels, groupSuggested, categories, words, category, parts]);

  const latest = useRef({ grid, actions });
  latest.current = { grid, actions };
  const tileActions = useMemo(
    (): TileActions => ({
      pick: (pos, e) => latest.current.grid.pick(pos, e.shiftKey ? "range" : e.ctrlKey || e.metaKey ? "toggle" : "only"),
      open: (it) => latest.current.grid.app.showSingle(it.index),
      toggleBurst: (first) => latest.current.grid.toggleBurst(first),
    }),
    [],
  );

  const days = useMemo(() => (parts ? daysOf(parts.parts) : 1), [parts]);
  // The rows are laid out again for a new array: only when the photos change.
  const drawn = useMemo(
    () =>
      sections.map((s) => ({
        key: s.key,
        items: s.items,
        head: s.part && (
          <SectionHead
            section={s}
            days={days}
            onSelect={(list) => latest.current.grid.mark(list)}
            onCategory={(list) => {
              latest.current.grid.mark(list);
              latest.current.actions.categoryOf(list);
            }}
          />
        ),
      })),
    [sections, days],
  );

  return (
    <div className="grid-view">
      <TopTools>
        <Button size="s" icon="reset" title={`${t.undo} (U)`} disabled={app.undoDepth.photos === 0} onClick={grid.undo}>
          {t.undo}
        </Button>
        <Button size="s" icon="grid" title={t.gridTitle} pressed onClick={actions.open}>
          {t.grid}
        </Button>
      </TopTools>
      <FilterRow grid={grid} />
      <div className="grid-view__rows">
        <PhotoRows
          ref={rows}
          label={t.photos}
          sections={drawn}
          itemKey={keyOf}
          ratio={ratio}
          foot={FOOT}
          startAt={at}
          current={at}
          place={grid.place}
          onVisible={onVisible}
          empty={<Empty grid={grid} />}
          renderItem={(it: Item, pos) => (
            <Tile
              item={it}
              pos={pos}
              data={data}
              actions={tileActions}
              current={pos === at}
              selected={it.frames.some((i) => selectedSet.has(i))}
            />
          )}
        />
      </div>
      <BottomBar>
        {actions.naming ? (
          <NameField
            count={grid.can.open.length}
            initial={actions.givenName}
            names={app.nameSuggestions}
            onSave={actions.saveName}
            onClose={actions.stopNaming}
          />
        ) : (
          <GridBar grid={grid} actions={actions} />
        )}
      </BottomBar>
      {actions.picking.length > 0 && <CategoryPicker indices={[...actions.picking]} onClose={actions.stopPicking} />}
    </div>
  );
}

const keyOf = (it: Item) => it.index;

/** No photo to show: why, and the way out. */
function Empty({ grid }: { grid: GridState }) {
  const t = useT().grid;
  const { filter, category, counts, app } = grid;
  const handled = EARLIER_FILTERS.find((f) => counts[f] > 0);
  const filtered = filter !== "all" || category !== "any";
  return (
    <div className="grid-view__empty">
      <p>{filtered ? t.empty.filter : handled ? t.empty.handled : t.empty.none}</p>
      {filtered && app.reviewTotal > 0 ? (
        <Button outline onClick={() => grid.show({ filter: "all", category: "any" })}>
          {t.empty.clear}
        </Button>
      ) : (
        handled && (
          <Button outline onClick={() => grid.show({ filter: handled, category: "any" })}>
            {`${t.show.earlierNames[handled]} (${counts[handled]})`}
          </Button>
        )
      )}
    </div>
  );
}
