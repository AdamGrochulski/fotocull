import { useT } from "../../../i18n";
import { COMPARE_MAX } from "../../../state/appStore";
import { Button, IconButton } from "../../../ui/Button";
import { Switch } from "../../../ui/Switch";
import { labelsOf, shareOf } from "./model";
import type { GridActions } from "./useGridActions";
import type { GridState } from "./useGrid";
import { exposureText, statusWord } from "./words";
import "./GridBar.css";

/** The bottom bar: about the current photo, or the selection and what can be
 * done with it. The rest is in the "..." menu. */
export function GridBar({ grid, actions }: { grid: GridState; actions: GridActions }) {
  const t = useT();
  const tb = t.grid.bar;
  const tk = t.grid.keys;
  const { targets, can, category } = grid;
  const { decisions, groupSuggested } = grid.app;
  const many = grid.selected.length > 0;
  if (targets.length === 0) return null;

  const all = (kind: "accept" | "reject") => can.open.length > 0 && can.open.every((i) => decisions[i]?.kind === kind);
  const suggested = category === "suggested" ? targets.filter((i) => groupSuggested[i]).length : 0;
  return (
    <div className="grid-bar">
      {many ? (
        <div className="grid-bar__count">
          <b aria-live="polite">{tb.selected(targets.length)}</b>
          <IconButton icon="close" label={tb.unselect} keys="Escape" onClick={grid.unselect} />
        </div>
      ) : (
        <About grid={grid} onRename={actions.name} />
      )}
      <span className="grid-bar__space" />
      {actions.rawPhotos.length > 0 && (
        <Switch checked={actions.rawOn} onChange={actions.rawSwitch} title={tb.rawTitle}>
          {tk.raw}
        </Switch>
      )}
      {suggested > 0 ? (
        <>
          <Button outline keys="Y" onClick={actions.acceptGroup} title={t.event.faces.acceptTitle}>
            {tb.groupYes(suggested)}
          </Button>
          <Button onClick={actions.dismissGroup} title={t.event.faces.dismissTitle}>
            {tb.groupNo}
          </Button>
        </>
      ) : (
        many && (
          <span className="grid-bar__more">
            {can.open.length > 0 && (
              <Button keys="N" onClick={actions.name}>
                {tk.name}
              </Button>
            )}
            <Button keys="K" onClick={actions.category}>
              {tk.category}
            </Button>
            {targets.length > 1 && (
              <Button
                keys="C"
                onClick={actions.compare}
                disabled={targets.length > COMPARE_MAX}
                title={targets.length > COMPARE_MAX ? tb.compareMax(COMPARE_MAX) : undefined}
              >
                {tk.compare}
              </Button>
            )}
          </span>
        )
      )}
      {can.noRaw.length > 0 && (
        <Button outline keys="R" pressed={can.noRaw.every((i) => !!decisions[i])} onClick={actions.addRaw}>
          {tk.addRaw}
        </Button>
      )}
      {can.restorable.length > 0 && (
        <Button outline keys="0" onClick={actions.restore}>
          {tk.restore}
        </Button>
      )}
      {can.open.length > 0 && (
        <Button variant="reject" keys="X" pressed={all("reject")} onClick={actions.reject}>
          {tk.reject}
        </Button>
      )}
      {can.open.length + can.restorable.length > 0 && (
        <Button variant="keep" keys="A" pressed={all("accept")} onClick={actions.keep}>
          {tk.keep}
        </Button>
      )}
    </div>
  );
}

/** The current photo's name, which renames it, and what is known about it. */
function About({ grid, onRename }: { grid: GridState; onRename: () => void }) {
  const t = useT().grid;
  const { item, current, app, statuses, categories, can } = grid;
  const photo = current === undefined ? undefined : app.photos[current];
  if (!item || current === undefined || !photo) return null;
  const d = app.decisions[current];
  const name = (d ?? app.draftFor(photo.hash))?.newName || photo.baseName;
  const status = statuses[current];
  const frames = item.frames.length;
  const { keep, reject } = shareOf(item.frames, app.decisions, statuses);
  const about = [
    frames > 1 && t.photo.burst(frames),
    // Decided frame by frame: the buttons can't show it.
    keep + reject > 0 && keep < frames && reject < frames && t.photo.keptOf(keep, frames),
    status && statusWord(status, !!d, t.photo),
    !photo.jpgPath && t.photo.rawOnly,
    exposureText(photo, t.photo.slow),
    ...labelsOf(item.frames, app.photoLabels).map((l) => categories.get(l.id)?.name),
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <div className="grid-bar__about">
      {can.open.length > 0 ? (
        <button
          type="button"
          className="grid-bar__name"
          onClick={onRename}
          title={name === photo.baseName ? t.bar.rename : `${name} (${photo.baseName}). ${t.bar.rename}`}
        >
          {name}
        </button>
      ) : (
        <span className="grid-bar__name">{name}</span>
      )}
      <span className="grid-bar__note" title={about}>
        {about}
      </span>
    </div>
  );
}
