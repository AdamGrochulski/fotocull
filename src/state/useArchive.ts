import { useEffect, useMemo, useState } from "react";
import { archiveMeta, planExport, type ArchivePhoto, type ExportPlan } from "../lib/export";
import { exportSettings } from "../lib/naming";
import { agendaDay } from "../lib/templates";
import type { MediaMeta } from "../types/photo";
import { useAppState } from "./appStore";

export type ScanMeta = ReadonlyMap<string, MediaMeta | null | undefined>;

/** The destination's archive with EXIF, read when the view opens and again
 * for a new `version` (more was copied). The backend keeps what it read, so
 * the next time is quick; the old list stays until then, `reading` meanwhile. */
export function useArchive(version: number | string = 0) {
  const { destDir, photos } = useAppState();
  const [read, setRead] = useState<{ list: ArchivePhoto[]; version: number | string }>();
  const [error, setError] = useState<string>();
  const scanMeta: ScanMeta = useMemo(() => {
    const m = new Map<string, MediaMeta | null | undefined>();
    for (const p of photos) if (p.hash && p.meta) m.set(p.hash, p.meta);
    return m;
  }, [photos]);
  useEffect(() => {
    if (!destDir) return;
    let live = true;
    archiveMeta(destDir, [...scanMeta.keys()])
      .then((a) => live && (setRead({ list: a, version }), setError(undefined)))
      .catch((e) => live && setError(String(e)));
    return () => {
      live = false;
    };
    // Labels and clocks only re-plan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destDir, version]);
  return { archive: read?.list, reading: !error && read?.version !== version, scanMeta, error };
}

/** What the category folders get, from these photos and the labels. */
export function useExportPlan(archive: ArchivePhoto[] | undefined, scanMeta: ScanMeta): ExportPlan | undefined {
  const { labels, categoryList, event } = useAppState();
  const { pattern, ascii } = exportSettings(event.info);
  const cats = useMemo(() => Object.fromEntries(categoryList.map((c) => [c.id, c])), [categoryList]);
  return useMemo(
    () =>
      archive &&
      planExport(archive, scanMeta, labels, cats, event.clocks, agendaDay(event.info), { pattern, ascii }, event),
    [archive, scanMeta, labels, cats, event, pattern, ascii],
  );
}
