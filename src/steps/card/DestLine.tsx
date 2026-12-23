import { folderNote } from "../../lib/folders";
import { useAppState } from "../../state/appStore";
import { useT } from "../../i18n";
import { Button } from "../../ui/Button";
import { shortPath } from "../../lib/paths";

/** Where kept photos go, with a way to change it, and that the source stays
 * as it is. */
export function DestLine({
  path,
  card,
  checked,
  disabled,
  onChange,
}: {
  path: string | null;
  /** The source is a card, not a folder. */
  card: boolean;
  /** Also say how far the check of the folder got (before a scan). */
  checked?: boolean;
  /** A copy is running into it. */
  disabled?: boolean;
  onChange?: () => void;
}) {
  const t = useT().card;
  const { folders } = useAppState();
  const note = checked ? folderNote("dest", folders.dest.status) : "ok";
  return (
    <div className="card-dest">
      {path && (
        <p>
          {t.keptGo}{" "}
          <b title={path}>{shortPath(path)}</b>
          {onChange && (
            <Button variant="link" disabled={disabled} title={disabled ? t.waitForCopy : undefined} onClick={onChange}>
              {t.change}
            </Button>
          )}
          {note !== "ok" && <span role="status"> {t.folder[note]}</span>}
        </p>
      )}
      <p>{card ? t.safeCard : t.safeFolder}</p>
    </div>
  );
}
