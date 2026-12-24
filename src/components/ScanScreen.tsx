import { useAppState } from "../state/appStore";
import { baseName } from "../lib/paths";
import { ShootReport } from "./ShootReport";
import { JobProgress } from "./JobProgress";
import { SettingsButton } from "./SettingsDialog";
import type { Photo } from "../types/photo";
import { useT } from "../i18n";
import { Icon } from "./Icon";
import "./ScanScreen.css";

/** Pair kind, for stats and labels. */
function pairKind(p: Photo): "pair" | "jpgOnly" | "arwOnly" {
  if (p.jpgPath && p.arwPath) return "pair";
  if (p.jpgPath) return "jpgOnly";
  return "arwOnly";
}

/** Scan screen (Stage 2): progress + pairing result. Review comes in Stage 4. */
export function ScanScreen() {
  const {
    phase,
    photos: listed,
    earlier,
    videos,
    scanProgress,
    scanStage,
    indexProgress,
    unreadable,
    shootPhotos,
    filteredOut,
    filteredOutVideos,
    duplicates,
    sharedWith,
    resetToSetup,
    startReview,
    cancelScan,
    cancelling,
    copyStage,
  } = useAppState();
  const t = useT();
  const ts = t.screens.scan;

  if (phase === "scanning") {
    const indexing = scanStage === "index" && !!indexProgress;
    return (
      <div className="scan-screen">
        <h2>{indexing ? ts.checking : ts.scanning}</h2>
        {indexing ? (
          // Files known from an earlier scan are counted done at once; only
          // new ones are read, so the estimate covers what is really left.
          <JobProgress
            key={indexProgress.jobId}
            label={indexProgress.kind === "video" ? ts.videos : ts.photos}
            done={indexProgress.done}
            total={indexProgress.total}
            bytesDone={indexProgress.bytesDone}
            bytesTotal={indexProgress.bytesTotal}
            onCancel={cancelScan}
            cancelling={cancelling}
          />
        ) : (
          <>
            <div className="scan-progress">
              <div>{ts.filesScanned(scanProgress?.filesScanned ?? 0)}</div>
              <div>{ts.photosFound(scanProgress?.imagesFound ?? 0)}</div>
            </div>
            <div className="scan-spinner" aria-hidden />
            <button className="fc-btn" onClick={cancelScan} disabled={cancelling}>
              {cancelling ? ts.stopping : t.common.cancel}
            </button>
          </>
        )}
      </div>
    );
  }

  // phase === "scanned". Photos from earlier sessions are only in the grid.
  const photos = listed.filter((p) => !(p.hash && earlier[p.hash]));
  const statuses = Object.values(earlier);
  const rejectedEarlier = statuses.filter((st) => st === "rejected").length;
  const noRaw = statuses.filter((st) => st === "noRaw").length;
  const pairs = photos.filter((p) => pairKind(p) === "pair").length;
  const jpgOnly = photos.filter((p) => pairKind(p) === "jpgOnly").length;
  const arwOnly = photos.filter((p) => pairKind(p) === "arwOnly").length;

  return (
    <div className="scan-screen">
      <header className="scan-header">
        <h2>{ts.result}</h2>
        <div className="scan-header__actions">
          <button
            className="fc-btn"
            onClick={resetToSetup}
            disabled={copyStage === "copying"}
            title={copyStage === "copying" ? ts.waitForCopy : undefined}
          >
            ← {ts.changeFolders}
          </button>
          {(listed.length > 0 || videos.length > 0) && (
            <button className="fc-btn fc-btn--primary" onClick={startReview}>
              {ts.startReview} →
            </button>
          )}
          <SettingsButton />
        </div>
      </header>

      {(filteredOut > 0 || filteredOutVideos > 0) && (
        <div className="scan-filtered">
          {ts.skipped(filteredOut, filteredOutVideos)}
          {(rejectedEarlier > 0 || noRaw > 0) && ` ${ts.earlierHint(noRaw)}`}
        </div>
      )}

      {duplicates > 0 && (
        <div className="scan-filtered">{ts.duplicates(duplicates)}</div>
      )}

      {sharedWith > 0 && (
        <div className="scan-filtered">{ts.shared(sharedWith)}</div>
      )}

      {unreadable.length > 0 && (
        <details className="scan-unreadable">
          <summary>{ts.unreadable(unreadable.length)}</summary>
          <ul>
            {unreadable.map((u) => (
              <li key={u.path}>
                <code>{u.path}</code>: {ts.leftOut[u.error as keyof typeof ts.leftOut] ?? u.error}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="scan-stats">
        <Stat label={ts.total} value={photos.length} />
        <Stat label={ts.pairs} value={pairs} />
        <Stat label={ts.jpgOnly} value={jpgOnly} />
        <Stat label={ts.arwOnly} value={arwOnly} />
        <Stat label={ts.videosMp4} value={videos.length} />
      </div>

      <ShootReport photos={shootPhotos} />

      {photos.length === 0 && videos.length === 0 ? (
        <p className="scan-empty">
          {filteredOut > 0 || filteredOutVideos > 0 ? ts.nothingNew : ts.noFiles}
        </p>
      ) : (
        <>
          {photos.length > 0 && (
            <div className="scan-list">
              <table>
                <thead>
                  <tr>
                    <th>{ts.name}</th>
                    <th>JPG</th>
                    <th>ARW</th>
                    <th>{ts.folder}</th>
                  </tr>
                </thead>
                <tbody>
                  {photos.map((p) => (
                    <tr key={p.jpgPath ?? p.arwPath}>
                      <td>{p.baseName}</td>
                      <td>{p.jpgPath ? <Icon name="check" /> : "-"}</td>
                      <td>{p.arwPath ? <Icon name="check" /> : "-"}</td>
                      <td className="scan-list__dir" title={p.sourceDir}>
                        {baseName(p.sourceDir)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {videos.length > 0 && (
            <div className="scan-list">
              <table>
                <thead>
                  <tr>
                    <th>{ts.video}</th>
                    <th>MP4</th>
                    <th>{ts.folder}</th>
                  </tr>
                </thead>
                <tbody>
                  {videos.map((v) => (
                    <tr key={v.path}>
                      <td>{v.baseName}</td>
                      <td>
                        <Icon name="check" />
                      </td>
                      <td className="scan-list__dir" title={v.sourceDir}>
                        {baseName(v.sourceDir)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="scan-stat">
      <div className="scan-stat__value">{value}</div>
      <div className="scan-stat__label">{label}</div>
    </div>
  );
}
