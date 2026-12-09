import { useMemo } from "react";
import { useAppState } from "../state/appStore";
import {
  ADJUST_KEYS,
  ADJUST_RANGE,
  clampAdjust,
  formatAdjust,
  NO_ADJUST,
  normalizeAdjust,
  type Adjust,
  type AdjustKey,
} from "../lib/adjust";
import { useT } from "../i18n";
import { Icon } from "./Icon";
import "./AdjustPanel.css";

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
export function AdjustPanel({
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
    <div
      className="adjust"
      role="dialog"
      aria-label={t.title}
      onWheel={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="adjust__head">
        <span className="adjust__title">{t.title}</span>
        <button className={`adjust__before ${before ? "is-on" : ""}`} onClick={onBefore} title={t.beforeTitle} aria-pressed={before}>
          {t.before}
        </button>
        <button className="adjust__close" onClick={onClose} aria-label={t.close} title={`${t.close} (D)`}>
          <Icon name="close" />
        </button>
      </div>
      <label className="adjust__target">
        <span>{t.target}</span>
        <select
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
      </label>
      {own && (target !== "photo" || catAdjust) && (
        <p className="adjust__note">
          {t.ownWins}{" "}
          <button className="adjust__link" onClick={() => updateEvent({ photoAdjust: { [hash]: null } }, true)}>
            {t.backToCategory}
          </button>
        </p>
      )}
      {ADJUST_KEYS.map((k) => {
        const [min, max, step] = ADJUST_RANGE[k];
        return (
          <label key={k} className="adjust__row" title={t.zeroTitle} onDoubleClick={() => set(k, 0)}>
            <span className="adjust__name">{t[k]}</span>
            <input
              type="range"
              min={min}
              max={max}
              step={step}
              value={current[k]}
              onChange={(e) => set(k, e.currentTarget.valueAsNumber)}
              onPointerUp={(e) => e.currentTarget.blur()}
            />
            <span className="adjust__value">{formatAdjust(k, current[k])}</span>
          </label>
        );
      })}
      <div className="adjust__foot">
        <button className="fc-btn" onClick={() => put(keepsOff ? NO_ADJUST : undefined)} title={t.resetTitle}>
          {t.reset}
        </button>
      </div>
      <p className="adjust__hint">{t.hint}</p>
    </div>
  );
}
