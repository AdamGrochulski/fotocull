import { useEffect, useMemo, useState } from "react";
import { copyText } from "../lib/clipboard";
import { buildReport, reportCsv, reportText } from "../lib/eventReport";
import type { ArchivePhoto } from "../lib/export";
import { estimatePeople } from "../lib/faces";
import { isOnSource, saveCsv } from "../lib/fs";
import { useAppState } from "../state/appStore";
import { countFaces, faceCount, useFacesVersion } from "../state/faces";
import { useSettings } from "../state/settings";
import { useArchive, useExportPlan } from "../state/useArchive";
import { useT } from "../i18n";
import { Button } from "../ui/Button";

/** Numbers for the event's write-up, to copy as text or save as CSV. */
export function EventSummary() {
  const { categoryList, event } = useAppState();
  const { event: t, common } = useT();
  const tr = t.report;
  const { archive, scanMeta, error } = useArchive();
  const plan = useExportPlan(archive, scanMeta);
  const { people, counted, total } = usePeople(archive);
  const [status, setStatus] = useState<{ text: string; problem?: boolean }>();
  const words = useMemo(() => ({ ...tr, kinds: t.kinds, photos: common.photos }), [tr, t.kinds, common]);
  const report = useMemo(
    () => plan && archive && buildReport(plan, archive.length, categoryList, event.info.date, people),
    [plan, archive, categoryList, event.info.date, people],
  );
  const text = report && reportText(report, words);

  async function save() {
    if (!report) return;
    try {
      const path = await saveCsv(tr.fileName(event.info.date), reportCsv(report, words));
      if (path) setStatus({ text: tr.saved(path) });
    } catch (e) {
      setStatus({ text: isOnSource(e) ? tr.onSource : String(e), problem: true });
    }
  }
  async function copy() {
    if (!text) return;
    try {
      await copyText(text);
      setStatus({ text: tr.copied });
    } catch (e) {
      setStatus({ text: String(e), problem: true });
    }
  }

  return (
    <>
      <section className="ev-part">
        {!archive && !error && <p className="ev-note">{tr.reading}</p>}
        {text && <pre className="ev-report">{text}</pre>}
        {report?.people !== undefined && (
          <p className="ev-note">
            {tr.people}: {tr.peopleNote}. {counted < total && tr.peopleCounting(counted, total)}
          </p>
        )}
        {error && <p className="ev-problem">{error}</p>}
      </section>
      <div className="ev-foot">
        <span className={status?.problem ? "ev-problem" : "ev-note"} role="status">
          {status?.text}
        </span>
        <Button outline disabled={!text} onClick={() => void copy()}>
          {tr.copy}
        </Button>
        <Button variant="main" disabled={!report} onClick={() => void save()}>
          {tr.save}
        </Button>
      </div>
    </>
  );
}

/** People at the event: the most faces on one archived photo. Photos copied
 * from another computer get counted from the archive's JPG. Undefined when
 * faces aren't counted at all, null while there is no number yet. */
function usePeople(archive: ArchivePhoto[] | undefined) {
  const { photos } = useAppState();
  const { detectFaces } = useSettings().settings;
  const withJpg = useMemo(() => archive?.filter((a) => a.jpg && a.present) ?? [], [archive]);
  useEffect(() => {
    if (!detectFaces || !withJpg.length) return;
    const onCard = new Map(photos.flatMap((p) => (p.hash && p.jpgPath ? [[p.hash, p.jpgPath] as const] : [])));
    countFaces(withJpg.map((a) => ({ hash: a.hash, path: onCard.get(a.hash) })));
  }, [withJpg, photos, detectFaces]);
  const version = useFacesVersion();
  return useMemo(() => {
    const counted = withJpg.filter((a) => faceCount(a.hash) !== undefined).length;
    const numbers = { counted, total: withJpg.length };
    if (!detectFaces) return { ...numbers, people: undefined };
    const estimate = estimatePeople(withJpg.map((a) => a.hash), faceCount);
    if (!estimate) return { ...numbers, people: null };
    const jpg = withJpg.find((a) => a.hash === estimate.hash)?.jpg;
    return { ...numbers, people: { count: estimate.count, file: jpg?.split(/[\\/]/).pop() } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [withJpg, detectFaces, version]);
}
