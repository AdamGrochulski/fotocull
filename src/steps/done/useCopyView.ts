import { useMemo } from "react";
import { runErrors, type CopyReport } from "../../lib/copy";
import { useAppState } from "../../state/appStore";
import { useT, type Dict } from "../../i18n";
import { countKept, firstUndecided, isNothing, rawTally, type CopyCount } from "./kept";

export type Failed = CopyReport["failed"][number];

/** "27 photos, 12 RAW and 2 videos". */
export function describe(c: CopyCount, { common, done }: Dict): string {
  const parts = [
    c.photos > 0 && common.photos(c.photos),
    c.raw > 0 && done.raw(c.raw),
    c.clips > 0 && common.videos(c.clips),
  ].filter((p) => p !== false);
  if (parts.length === 0) return common.photos(0);
  // A number stays on the line of what it counts.
  const kept = parts.map((p) => p.replace(" ", "\u00a0"));
  const last = kept.pop()!;
  return kept.length > 0 ? `${kept.join(", ")} ${done.and} ${last}` : last;
}

/** The copy as Done shows it, worked out from the decisions and the reports. */
export function useCopyView() {
  const {
    photos,
    decisions,
    earlier,
    videos,
    videoDecisions,
    copyState,
    copyStage,
    pendingCopies,
    copyReport,
    videoReport,
    copyCancelled,
    photoNumber,
  } = useAppState();
  const t = useT();

  const kept = useMemo(() => {
    const c = { photos, decisions, earlier, videos, videoDecisions, copyState };
    return {
      pending: countKept(c, undefined),
      running: countKept(c, "copying"),
      copied: countKept(c, "copied"),
      raw: rawTally(c),
      next: firstUndecided(c),
    };
  }, [photos, decisions, earlier, videos, videoDecisions, copyState]);
  const { pending, copied } = kept;

  // A photo that failed and was rejected since is no longer a problem.
  const failed = useMemo(() => {
    const waits = new Set<string>();
    decisions.forEach((d, i) => d?.kind === "accept" && waits.add(photos[i]?.hash ?? ""));
    videoDecisions.forEach((d, i) => d?.kind === "accept" && waits.add(videos[i]?.hash ?? ""));
    return [...(copyReport?.failed ?? []), ...(videoReport?.failed ?? [])].filter(
      (f) => waits.has(f.hash) && !copyState[f.hash],
    );
  }, [copyReport, videoReport, decisions, photos, videoDecisions, videos, copyState]);
  const failedByHash = useMemo(() => new Map(failed.map((f) => [f.hash, f])), [failed]);
  const errors = useMemo(
    () => (isNothing(pending) ? [] : [...runErrors(copyReport), ...runErrors(videoReport)]),
    [pending, copyReport, videoReport],
  );

  // Photos of this session: earlier rejects are in no number here.
  const rejected =
    decisions.filter((d, i) => d?.kind === "reject" && photoNumber(i) > 0).length +
    videoDecisions.filter((d) => d?.kind === "reject").length;
  const renamed = [...decisions, ...videoDecisions].filter((d) => d?.kind === "accept" && d.newName).length;

  return {
    ...kept,
    /** Kept and not copied: photos (also those that only get their RAW) and clips. */
    waiting: pendingCopies,
    what: describe(pending, t),
    copying: copyStage === "copying",
    stopped: copyCancelled && !isNothing(pending),
    failed,
    failedByHash,
    errors,
    anyCopied: !isNothing(copied),
    files: (copyReport?.filesCopied ?? 0) + (videoReport?.filesCopied ?? 0),
    already: (copyReport?.alreadyCopied.length ?? 0) + (videoReport?.alreadyCopied.length ?? 0),
    rejected,
    renamed,
  };
}

export type CopyView = ReturnType<typeof useCopyView>;
