import { useState } from "react";
import { useT } from "../../i18n";
import { retryPreview } from "../../lib/previews";
import type { Photo } from "../../types/photo";
import { Button } from "../../ui/Button";

/** In the photo's place: it has only a RAW. */
export function RawOnly() {
  const t = useT().choose.stage;
  return (
    <div className="viewer__message">
      <span>{t.rawOnly}</span>
      <span>{t.rawOnlyKeep}</span>
    </div>
  );
}

/** In the photo's place: no preview could be made of it, or read. */
export function PreviewFailed({ photo }: { photo: Photo }) {
  const t = useT().choose.stage;
  const [busy, setBusy] = useState(false);
  async function retry() {
    if (!photo.hash || !photo.jpgPath) return;
    setBusy(true);
    await retryPreview({ hash: photo.hash, path: photo.jpgPath });
    setBusy(false);
  }
  return (
    <div className="viewer__message">
      <span>{t.failed}</span>
      <Button size="s" outline onClick={() => void retry()} disabled={busy}>
        {busy ? t.retrying : t.retry}
      </Button>
    </div>
  );
}
