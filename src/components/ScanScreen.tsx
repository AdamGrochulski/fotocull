import { useAppState } from "../state/appStore";
import { baseName } from "../lib/paths";
import { ShootReport } from "./ShootReport";
import { JobProgress } from "./JobProgress";
import { SettingsButton } from "./SettingsDialog";
import type { Photo } from "../types/photo";
import "./ScanScreen.css";

/** Pair kind — for stats and labels. */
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

  if (phase === "scanning") {
    const indexing = scanStage === "index" && !!indexProgress;
    return (
      <div className="scan-screen">
        <h2>{indexing ? "Checking files…" : "Scanning media…"}</h2>
        {indexing ? (
          // Files known from an earlier scan are counted done at once; only
          // new ones are read, so the estimate covers what is really left.
          <JobProgress
            key={indexProgress.jobId}
            label={indexProgress.kind === "video" ? "Videos" : "Photos"}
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
              <div>Files scanned: {scanProgress?.filesScanned ?? 0}</div>
              <div>Photos found: {scanProgress?.imagesFound ?? 0}</div>
            </div>
            <div className="scan-spinner" aria-hidden />
            <button className="fc-btn" onClick={cancelScan} disabled={cancelling}>
              {cancelling ? "Stopping…" : "Cancel"}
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
        <h2>Scan result</h2>
        <div className="scan-header__actions">
          <button
            className="fc-btn"
            onClick={resetToSetup}
            disabled={copyStage === "copying"}
            title={copyStage === "copying" ? "Wait for the copy to finish" : undefined}
          >
            ← Change folders
          </button>
          {(listed.length > 0 || videos.length > 0) && (
            <button className="fc-btn fc-btn--primary" onClick={startReview}>
              Start review →
            </button>
          )}
          <SettingsButton />
        </div>
      </header>

      {(filteredOut > 0 || filteredOutVideos > 0) && (
        <div className="scan-filtered">
          Skipped {filteredOut} photo(s)
          {filteredOutVideos > 0 && ` and ${filteredOutVideos} video(s)`} — already
          handled earlier (copied or rejected), matched by content hash.
          {(rejectedEarlier > 0 || noRaw > 0) &&
            ` In the grid, "rejected earlier" can bring back a reject and "no RAW" can add the ARW of ${
              noRaw === 1 ? "a photo" : "photos"
            } copied without it.`}
        </div>
      )}

      {duplicates > 0 && (
        <div className="scan-filtered">
          {duplicates} file(s) are on the card more than once (same content in
          another folder), so each is shown and copied once.
        </div>
      )}

      {sharedWith > 0 && (
        <div className="scan-filtered">
          This destination is shared with {sharedWith} other computer(s): what was
          copied or rejected there is skipped here too. If two people copy the
          same photo before the folder syncs, it is copied twice; nothing is lost.
        </div>
      )}

      {unreadable.length > 0 && (
        <details className="scan-unreadable">
          <summary>
            {unreadable.length} file(s) could not be read and were left out
          </summary>
          <ul>
            {unreadable.map((u) => (
              <li key={u.path}>
                <code>{u.path}</code>: {u.error}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="scan-stats">
        <Stat label="Photos total" value={photos.length} />
        <Stat label="JPG+ARW pairs" value={pairs} />
        <Stat label="JPG only" value={jpgOnly} />
        <Stat label="ARW only" value={arwOnly} />
        <Stat label="Videos (MP4)" value={videos.length} />
      </div>

      <ShootReport photos={shootPhotos} />

      {photos.length === 0 && videos.length === 0 ? (
        <p className="scan-empty">
          {filteredOut > 0 || filteredOutVideos > 0
            ? "Nothing new — every item here was already copied or rejected in an earlier session."
            : "No JPG/ARW/MP4 files found in the selected folder."}
        </p>
      ) : (
        <>
          {photos.length > 0 && (
            <div className="scan-list">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>JPG</th>
                    <th>ARW</th>
                    <th>Folder</th>
                  </tr>
                </thead>
                <tbody>
                  {photos.map((p) => (
                    <tr key={p.jpgPath ?? p.arwPath}>
                      <td>{p.baseName}</td>
                      <td>{p.jpgPath ? "✓" : "—"}</td>
                      <td>{p.arwPath ? "✓" : "—"}</td>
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
                    <th>Video</th>
                    <th>MP4</th>
                    <th>Folder</th>
                  </tr>
                </thead>
                <tbody>
                  {videos.map((v) => (
                    <tr key={v.path}>
                      <td>{v.baseName}</td>
                      <td>✓</td>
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
