import { useMemo, type ReactNode } from "react";
import { getPreview, usePreviewsVersion } from "../../lib/previews";
import { shootReport, shutterLabel, type Tip } from "../../lib/report";
import { useSettings } from "../../state/settings";
import { useT, type Dict } from "../../i18n";
import type { Photo } from "../../types/photo";
import "./ShootReport.css";

/** Fewer photos than this say too little about how a shoot went. */
const MIN_PHOTOS = 10;

/**
 * How the camera behaved over the shoot (shutter, ISO ceiling, lens use,
 * clipping) and what to change next time. Read from EXIF and the cached
 * previews; nothing here is a verdict on single photos.
 */
export function ShootReport({
  photos,
  fallback = null,
}: {
  photos: Photo[];
  /** Shown when there are too few photos with EXIF. */
  fallback?: ReactNode;
}) {
  const t = useT();
  const tr = t.report;
  const version = usePreviewsVersion();
  const gapMs = useSettings().settings.burstGapSec * 1000;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const r = useMemo(() => shootReport(photos, getPreview, gapMs), [photos, version, gapMs]);
  if (r.measured < MIN_PHOTOS) return fallback;
  // Red only for what a tip below explains: the two must not disagree.
  const advised = new Set(r.tips.map((tip) => tip.code));
  const pct = (k: number) => Math.round((k / r.measured) * 100);

  return (
    <div className="report">
      <p className="report-from">{tr.fromExif(r.measured)}</p>

      <div className="report-figures">
        <Figure
          value={`${pct(r.slow)}%`}
          label={tr.slower}
          warn={advised.has("isoLimit") || advised.has("motionBlur") || advised.has("openLens")}
          note={r.slowest ? tr.slowest(shutterLabel(r.slowest)) : undefined}
        />
        <Figure
          value={r.isoMax ? `ISO ${r.isoMax}` : tr.notAvailable}
          label={tr.highestIso}
          note={r.isoMax ? tr.atIsoMax(r.atIsoMax) : undefined}
        />
        <Figure
          value={String(r.bursts)}
          label={tr.bursts(r.bursts)}
          note={tr.framesInBursts(r.framesInBursts)}
        />
        <Figure
          value={r.analysed ? String(r.overexposed) : "..."}
          label={tr.overexposed(r.overexposed)}
          warn={advised.has("clipping")}
          note={r.analysed < photos.length ? tr.checked(r.analysed, photos.length) : tr.allChecked}
        />
      </div>

      {r.lenses.length > 0 && (
        <ul className="report-lenses">
          {r.lenses.map((l) => (
            <li key={l.lens}>
              <span className="report-lenses__name">{l.lens || tr.unknownLens}</span>
              <span>{t.common.photos(l.count)}</span>
              {l.medianF && (
                <span>
                  {tr.mostly(l.medianF.toFixed(1))}
                  {l.maxAperture ? ` (${tr.opensTo(l.maxAperture)})` : ""}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {r.tips.length > 0 ? (
        <ul className="report-tips">
          {r.tips.map((tip) => {
            const { title, detail } = tipText(tr.tips, tip);
            return (
              <li key={tip.code === "openLens" ? `${tip.code}:${tip.lens}` : tip.code}>
                <strong>{title}.</strong> {detail}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="report-ok">{tr.noTips}</p>
      )}
    </div>
  );
}

/** A tip's headline and reason in the chosen language. */
function tipText(d: Dict["report"]["tips"], tip: Tip): { title: string; detail: string } {
  switch (tip.code) {
    case "isoLimit":
      return {
        title: d.isoLimit.title(tip.isoMax),
        detail: d.isoLimit.detail(tip.count, tip.pct, tip.isoMax, tip.slow),
      };
    case "motionBlur":
      return {
        title: d.motionBlur.title(),
        detail: d.motionBlur.detail(tip.count, tip.pct, shutterLabel(tip.slowest)),
      };
    case "openLens":
      return {
        title: d.openLens.title(tip.lens),
        detail: d.openLens.detail(tip.maxAperture, tip.medianF, tip.stops, tip.slow, tip.count),
      };
    case "clipping":
      return {
        title: d.clipping.title(),
        detail: d.clipping.detail(tip.overexposed, tip.analysed),
      };
  }
}

function Figure({
  value,
  label,
  note,
  warn,
}: {
  value: string;
  label: string;
  note?: string;
  warn?: boolean;
}) {
  return (
    <div className={`report-figure ${warn ? "is-warn" : ""}`}>
      <div className="report-figure__value">{value}</div>
      <div className="report-figure__label">{label}</div>
      {note && <div className="report-figure__note">{note}</div>}
    </div>
  );
}
