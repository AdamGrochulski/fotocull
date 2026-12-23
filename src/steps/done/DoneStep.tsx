import type { Binding } from "../../lib/keys";
import { useKeymap } from "../../shell/keymap";
import { TopTools } from "../../shell/slots";
import { UndoTool } from "../../shell/UndoTool";
import { useAppState } from "../../state/appStore";
import { useT } from "../../i18n";
import { CopyPart } from "./CopyPart";
import { KeptPhotos } from "./KeptPhotos";
import { SendPart } from "./SendPart";
import { useCopyView } from "./useCopyView";
import { useEnterRest } from "./useEnterRest";
import "./DoneStep.css";

/** Step 3: what is kept, the copy, what to do with it. */
export function DoneStep() {
  const { photos, showChoose, showGrid, undoLast, undoDepth, rawForAll, finish, startScan, canProceed, doneByDecision } =
    useAppState();
  const t = useT();
  const tc = t.done.copy;
  const view = useCopyView();
  const enterRests = useEnterRest(doneByDecision);
  const { raw, copying, waiting } = view;
  const rawAll = raw.able > 0 && raw.on === raw.able;
  const canCopy = !copying && waiting > 0;

  const lookOver = () => {
    showChoose();
    if (photos.length > 0) showGrid();
  };
  const keymap: Binding[] = [
    {
      keys: ["Enter"],
      run: () => (enterRests() ? undefined : canCopy ? void finish() : false),
      hint: canCopy ? { label: t.done.copy.run(view.what) } : undefined,
    },
    {
      keys: ["R"],
      run: () => (raw.able > 0 && !copying ? rawForAll(!rawAll) : false),
      hint: raw.able > 0 ? { label: tc.rawAll } : undefined,
    },
    { keys: ["U", "Backspace", "Mod+Z"], run: undoLast, hint: { label: t.actions.undo }, menu: {} },
    { keys: ["["], run: () => showChoose(), hint: { label: t.done.empty.back } },
    { keys: ["G"], run: lookOver, hint: { label: t.actions.grid }, menu: {} },
    { keys: [], run: () => void startScan(), hint: { label: tc.scanAgain }, menu: { disabled: copying || !canProceed } },
  ];
  useKeymap(keymap, t.shell.keymaps.done);

  return (
    <div className="done">
      <TopTools>
        <UndoTool steps={undoDepth.photos + undoDepth.videos} onUndo={undoLast} />
      </TopTools>
      <KeptPhotos failed={view.failedByHash} />
      <aside className="done__panel">
        <CopyPart view={view} rawAll={rawAll} onLookOver={lookOver} />
        <SendPart view={view} />
      </aside>
    </div>
  );
}
