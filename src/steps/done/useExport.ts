import { useEffect, useMemo, useRef, useState } from "react";
import { exportCategories, type ExportReport } from "../../lib/export";
import { newJobId } from "../../lib/jobs";
import { missingBuiltins } from "../../lib/labels";
import { exportSettings } from "../../lib/naming";
import { useAppState } from "../../state/appStore";
import { clearExport, startExport, useExportJob, type ExportJob } from "../../state/exportJob";
import { useArchive, useExportPlan } from "../../state/useArchive";
import { useT } from "../../i18n";
import { exportBlocked, outdated, withKept } from "./exportState";

/** A pause in typing before the disk is asked what would change. */
const CHECK_AFTER_MS = 300;

/** The category export: what it would write, a dry run whenever that changes,
 * and the job, which runs on while the user is elsewhere. */
export function useExport(copying: boolean) {
  const { destDir, photos, decisions, copyState, event, updateEvent } = useAppState();
  const builtinNames = useT().event.builtin;
  const last = useExportJob();
  // How an export into another destination went doesn't belong here.
  const job: ExportJob = "destDir" in last && last.destDir !== destDir ? { kind: "idle" } : last;
  const running = job.kind === "running";
  const { full, web } = exportSettings(event.info);
  const variants = useMemo(() => ({ full, web }), [full, web]);

  const copied = Object.values(copyState).filter((s) => s === "copied").length;
  const { archive, reading, scanMeta, error: readError } = useArchive(copied);
  const plan = useExportPlan(archive, scanMeta);
  const later = useMemo(() => archive && withKept(archive, photos, decisions), [archive, photos, decisions]);
  const planLater = useExportPlan(later, scanMeta);

  const [dry, setDry] = useState<ExportReport>();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string>();
  const busy = useRef(false);
  busy.current = running || copying;
  useEffect(() => {
    setDry(undefined);
    if (!destDir || !plan || running || copying || (!full && !web)) return;
    let live = true;
    setChecking(true);
    const timer = setTimeout(() => {
      exportCategories(destDir, newJobId("export"), plan.items, variants, true)
        .then(
          (report) => live && (setDry(report), setError(undefined)),
          (e) => live && setError(String(e)),
        )
        .finally(() => live && setChecking(false));
    }, CHECK_AFTER_MS);
    return () => {
      live = false;
      clearTimeout(timer);
      setChecking(false);
    };
  }, [destDir, plan, variants, full, web, running, copying]);

  const finished = job.kind === "done" ? job.report : undefined;
  useEffect(() => {
    if (finished && dry && outdated(finished, dry)) clearExport();
  }, [finished, dry]);

  async function run() {
    if (!destDir || !plan || busy.current) return;
    // Built-ins get their name saved, so every computer makes the same folder.
    const builtins = missingBuiltins(event.categories, builtinNames, event.info.template);
    if (Object.keys(builtins).length) updateEvent({ categories: builtins });
    setError(undefined);
    await startExport(destDir, plan.items, variants);
  }

  const ready = plan?.items.length ?? 0;
  const waiting = Math.max(0, (planLater?.items.length ?? 0) - ready);
  return {
    job,
    plan,
    /** The same with the kept photos that aren't copied yet. */
    planLater,
    waiting,
    dry,
    checking,
    error: readError ?? error ?? (job.kind === "failed" ? job.error : undefined),
    blocked: exportBlocked({
      read: !!plan && !reading,
      variants: full || web,
      copying,
      ready,
      waiting,
      leftovers: dry?.removed ?? 0,
    }),
    run,
  };
}

export type ExportView = ReturnType<typeof useExport>;
