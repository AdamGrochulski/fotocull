import { useMemo } from "react";
import { useT } from "../../i18n";
import {
  ADJUST_KEYS,
  ADJUST_RANGE,
  clampAdjust,
  formatAdjust,
  NO_ADJUST,
  normalizeAdjust,
  type Adjust,
  type AdjustKey,
} from "../../lib/adjust";
import { useAppState } from "../../state/appStore";
import { Button, IconButton } from "../../ui/Button";
import "./Correction.css";

/** Where a correction goes: one photo, or a category by id. */
export type AdjustTarget = "photo" | string;

/** What the single view shows and edits for a photo: the target in use, the
 * correction drawn (none while "before" is on) and where it comes from. */
export function useAdjustView(index: number, wanted: AdjustTarget | undefined, before: boolean) {
  const { photos, photoLabels, event } = useAppState();
  const hash = photos[index]?.hash;
  const ids = (photoLabels[index] ?? []).map((l) => l.id);
  const own = hash ? event.photoAdjust[hash] : undefined;
  // The category whose correction the photo shows: the first with one.
  const shownCat = ids.find((id) => event.adjust[id]) ?? ids[0];
  const target: AdjustTarget =
    wanted === "photo" || (wanted && ids.includes(wanted)) ? wanted : own || !shownCat ? "photo" : shownCat;
  const viewCat = target === "photo" ? shownCat : target;
  const applied = own ?? (viewCat ? event.adjust[viewCat] : undefined);
  return { hash, ids, own, target, viewCat, applied, shown: before ? undefined : applied };
}

/** Sliders for the correction of a photo or of a category it is in (D). */
export function Correction({
  index,
  wanted,
  onTarget,
  before,
  onBefore,
  onClose,
}: {
  index: number;
  wanted: AdjustTarget | undefined;
  onTarget: (t: AdjustTarget) => void;
  before: boolean;
  onBefore: () => void;
  onClose: () => void;
}) {
  const { event, categoryList, photoLabels, updateEvent } = useAppState();
  const t = useT().event.adjust;
  const { hash, ids, own, target, viewCat, applied } = useAdjustView(index, wanted, before);
  const byId = useMemo(() => new Map(categoryList.map((c) => [c.id, c])), [categoryList]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const list of photoLabels) for (const l of list) m.set(l.id, (m.get(l.id) ?? 0) + 1);
    return m;
  }, [photoLabels]);
  if (!hash) return null;

  const catAdjust = viewCat ? event.adjust[viewCat] : undefined;
  const current: Adjust = target === "photo" ? (applied ?? NO_ADJUST) : (catAdjust ?? NO_ADJUST);
  // A photo's own correction may be "none", to keep the category's away.
  const keepsOff = target === "photo" && !!catAdjust;
  function put(next: Adjust | undefined) {
    if (target === "photo") updateEvent({ photoAdjust: { [hash!]: next ?? null } }, true);
    else updateEvent({ adjust: { [target]: next ?? null } }, true);
  }
  const set = (k: AdjustKey, v: number) => {
    const next = { ...current, [k]: v };
    put(keepsOff ? clampAdjust(next) : normalizeAdjust(next));
  };

  return (
    <section className="correction" aria-label={t.title}>
      <header>
        <h2 title={t.hint}>{t.title}</h2>
        <IconButton icon="close" label={t.close} keys="D" onClick={onClose} />
      </header>
      <select
        aria-label={t.target}
        title={t.target}
        value={target}
        onChange={(e) => {
          onTarget(e.currentTarget.value);
          e.currentTarget.blur();
        }}
      >
        {ids.map((id) => (
          <option key={id} value={id}>
            {t.targetCategory(byId.get(id)?.name ?? id, counts.get(id) ?? 0)}
          </option>
        ))}
        <option value="photo">{t.targetPhoto}</option>
      </select>
      {own && (target !== "photo" || catAdjust) && (
        <p title={t.ownWins}>
          <Button variant="link" onClick={() => updateEvent({ photoAdjust: { [hash]: null } }, true)}>
            {t.backToCategory}
          </Button>
        </p>
      )}
      {ADJUST_KEYS.map((k) => {
        const [min, max, step] = ADJUST_RANGE[k];
        return (
          <label key={k} title={t.zeroTitle} onDoubleClick={() => set(k, 0)}>
            <span>{t[k]}</span>
            <b>{formatAdjust(k, current[k], t.decimal)}</b>
            <input
              type="range"
              aria-label={t[k]}
              aria-valuetext={formatAdjust(k, current[k], t.decimal)}
              min={min}
              max={max}
              step={step}
              value={current[k]}
              onChange={(e) => set(k, e.currentTarget.valueAsNumber)}
              onPointerUp={(e) => e.currentTarget.blur()}
            />
          </label>
        );
      })}
      <footer>
        <Button size="s" outline pressed={before} onClick={onBefore} title={t.beforeTitle}>
          {t.before}
        </Button>
        <Button size="s" outline onClick={() => put(keepsOff ? NO_ADJUST : undefined)} title={t.resetTitle}>
          {t.reset}
        </Button>
      </footer>
    </section>
  );
}
