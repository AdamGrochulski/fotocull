import { useMemo, useState } from "react";
import { useAppState } from "../../state/appStore";
import { useT } from "../../i18n";
import type { Photo } from "../../types/photo";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { rawCounts } from "./summary";

/** What is unusual about the scan, one quiet line each. */
export function Notes({ photos }: { photos: Photo[] }) {
  const { unreadable, duplicates, sharedWith } = useAppState();
  const t = useT().card;
  const [list, setList] = useState(false);
  const { raw, only } = useMemo(() => rawCounts(photos), [photos]);
  const reason = (error: string) => t.reasons[error as keyof typeof t.reasons] ?? error;

  return (
    <div className="card-notes">
      {unreadable.length > 0 && (
        <p>
          <Button variant="link" onClick={() => setList(true)}>
            {t.unreadable(unreadable.length)}
          </Button>
        </p>
      )}
      {photos.length > 0 && raw === 0 && <p>{t.noRaw}</p>}
      {raw > 0 && raw < photos.length && <p>{t.someRaw(raw, photos.length)}</p>}
      {only > 0 && <p>{t.rawOnly(only)}</p>}
      {duplicates > 0 && <p>{t.duplicates(duplicates)}</p>}
      {sharedWith > 0 && <p title={t.sharedHint}>{t.shared(sharedWith)}</p>}
      {list && (
        <Dialog title={t.unreadable(unreadable.length)} size="l" onClose={() => setList(false)}>
          <ul className="card-unread">
            {unreadable.map((u) => (
              <li key={u.path}>
                <span>{u.path}</span> {reason(u.error)}
              </li>
            ))}
          </ul>
        </Dialog>
      )}
    </div>
  );
}
