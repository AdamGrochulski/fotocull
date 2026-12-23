import { useT } from "../../i18n";
import type { FolderRole } from "../../types/fs";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { FolderRows } from "./FolderRows";
import type { FolderRow } from "./useFolderRows";

/** Choose the source or the destination: a known folder, or any other. */
export function FolderDialog({
  role,
  rows,
  onClose,
  onPick,
  onChoose,
}: {
  role: FolderRole;
  rows: FolderRow[];
  onClose: () => void;
  /** Open the system's folder window. */
  onPick: () => void;
  onChoose: (path: string) => void;
}) {
  const t = useT().card;
  const title = role === "source" ? t.pickSource : t.pickDest;
  return (
    <Dialog
      title={title}
      onClose={onClose}
      actions={
        <Button
          variant="main"
          onClick={() => {
            onClose();
            onPick();
          }}
        >
          {t.chooseOther}
        </Button>
      }
    >
      <FolderRows
        label={title}
        rows={rows}
        onChoose={(path) => {
          onClose();
          onChoose(path);
        }}
      />
    </Dialog>
  );
}
