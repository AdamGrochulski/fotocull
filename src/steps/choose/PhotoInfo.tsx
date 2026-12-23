import { Fragment, useMemo } from "react";
import { useT } from "../../i18n";
import { cameraKey, formatLocal, parseLocal } from "../../lib/labels";
import { exposureLabel, type PreviewInfo } from "../../lib/previews";
import { useAppState } from "../../state/appStore";
import { useFaces } from "../../state/faces";
import { useSettings } from "../../state/settings";
import type { MediaMeta } from "../../types/photo";
import "./PhotoInfo.css";

/** Aperture, shutter, ISO and focal length, those the EXIF has. */
export function exposureOf(m: MediaMeta | null | undefined): string {
  if (!m) return "";
  return [m.aperture, m.shutter, m.iso && `ISO ${m.iso}`, m.focalLength].filter(Boolean).join(", ");
}

/** The photo's categories, beside its name: they must be seen to change in
 * any window. They lead to the list of all (K). */
export function Categories({ index, onPick }: { index: number; onPick: () => void }) {
  const { photoLabels, categoryList } = useAppState();
  const t = useT().choose.info;
  const names = useMemo(() => new Map(categoryList.map((c) => [c.id, c.name])), [categoryList]);
  const labels = (photoLabels[index] ?? []).flatMap((l) => {
    const name = names.get(l.id);
    return name ? [{ name, auto: l.auto }] : [];
  });
  if (labels.length === 0) return null;
  return (
    <div className="info__line info__categories">
      <button
        type="button"
        onClick={onPick}
        title={`${labels.map((l) => (l.auto ? t.byTime(l.name) : l.name)).join(", ")} (K)`}
      >
        {labels.map((l) => l.name).join(", ")}
      </button>
    </div>
  );
}

/**
 * The line under the name, in order of use: what doesn't fit is cut at its
 * end and can be read on hover. The correction and the time lead to their
 * windows.
 */
export function PhotoInfo({
  index,
  preview,
  correction,
  onCorrection,
  onClock,
}: {
  index: number;
  preview?: PreviewInfo;
  /** The correction the photo is shown with, in words. */
  correction?: string;
  onCorrection?: () => void;
  onClock?: () => void;
}) {
  const { photos, event } = useAppState();
  const { settings } = useSettings();
  const t = useT();
  const tx = t.choose.info;
  const photo = photos[index];
  const faces = useFaces(photo?.hash);
  if (!photo) return null;

  const m = photo.meta;
  const exposure = preview && exposureLabel(preview);
  const taken = parseLocal(m?.capturedAt);
  const offset = event.clocks[cameraKey(m)]?.offsetSec ?? 0;
  const time = taken === undefined ? undefined : formatLocal(taken + offset * 1000);

  const parts: { key: string; text?: string | false | null; title?: string; onClick?: () => void }[] = [
    { key: "exif", text: exposureOf(m) },
    {
      key: "exposure",
      text: exposure && exposure !== "ok" && tx[exposure],
      title: preview && tx.clippedTitle(preview.overPct, preview.underPct),
    },
    { key: "correction", text: onCorrection && correction, title: t.event.adjust.chipTitle, onClick: onCorrection },
    {
      key: "faces",
      text: settings.detectFaces && !!faces?.length && t.event.faces.count(faces.length),
      title: t.event.faces.countTitle,
    },
    {
      key: "time",
      text: onClock && time?.time,
      title: taken === undefined ? "" : t.event.clock.timeTitle(`${formatLocal(taken).date} ${formatLocal(taken).time}`),
      onClick: onClock,
    },
    { key: "lens", text: onClock && m?.lens },
  ];
  const shown = parts.filter((p) => p.text);
  const all = shown.map((p) => p.text).join("\n");
  return (
    <div className="info__line" title={all}>
      {shown.map((p, i) => (
        <Fragment key={p.key}>
          {i > 0 && <span className="info__gap"> </span>}
          {p.onClick ? (
            <button type="button" onClick={p.onClick} title={p.title}>
              {p.text}
            </button>
          ) : (
            <span title={p.title}>{p.text}</span>
          )}
        </Fragment>
      ))}
    </div>
  );
}

/** Enough faces for a group photo: asked in place of the line. */
export function GroupQuestion({ index }: { index: number }) {
  const { photos, acceptGroup, dismissGroup } = useAppState();
  const t = useT().event.faces;
  const faces = useFaces(photos[index]?.hash);
  return (
    <div className="info__line" title={`${t.suggestTitle} ${t.countTitle}`}>
      {t.suggest(faces?.length ?? 0)}
      <span className="info__gap"> </span>
      <button type="button" className="is-answer" onClick={() => acceptGroup([index])} title={t.acceptTitle}>
        {t.accept}
      </button>
      <span className="info__gap"> </span>
      <button type="button" className="is-answer" onClick={() => dismissGroup([index])} title={t.dismissTitle}>
        {t.dismiss}
      </button>
    </div>
  );
}
