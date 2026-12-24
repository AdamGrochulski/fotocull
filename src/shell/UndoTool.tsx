import { useT } from "../i18n";
import { Button } from "../ui/Button";

/** Undo in the top bar: the first of a view's tools. */
export function UndoTool({ steps, onUndo }: { /** How many changes can be undone. */ steps: number; onUndo: () => void }) {
  const t = useT().actions;
  return (
    <Button size="s" icon="reset" onClick={onUndo} disabled={steps === 0} title={t.undoTitle}>
      {t.undo}
    </Button>
  );
}
