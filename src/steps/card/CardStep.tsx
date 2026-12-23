import { useState } from "react";
import { useAppState } from "../../state/appStore";
import type { FolderRole } from "../../types/fs";
import { FolderDialog } from "./FolderDialog";
import { Result } from "./Result";
import { Scanning } from "./Scanning";
import { Setup } from "./Setup";
import { UpdateNotice } from "./UpdateNotice";
import { useCardStep } from "./useCardStep";
import { useFolderRows } from "./useFolderRows";
import "./CardStep.css";

/** Step 1: find the card, scan it, say what is on it. */
export function CardStep() {
  const { phase, tally } = useAppState();
  const step = useCardStep();
  const [dialog, setDialog] = useState<FolderRole | null>(null);
  const rows = { source: useFolderRows("source", step.cards), dest: useFolderRows("dest", step.cards) };
  // With nothing to offer, straight to the system's own window.
  const change = (role: FolderRole) => (rows[role].length ? setDialog(role) : void step.pick(role));

  const scanning = phase === "scanning" || step.settling;
  const view = scanning ? (
    <Scanning step={step} />
  ) : phase === "setup" ? (
    <Setup step={step} onChange={change} />
  ) : (
    <Result step={step} onChange={change} />
  );
  return (
    <div className="card-step">
      {/* It restarts the app, so not once choosing has begun. */}
      {!scanning && !tally && <UpdateNotice />}
      <div className="card-step__column">{view}</div>
      {dialog && (
        <FolderDialog
          role={dialog}
          rows={rows[dialog]}
          onClose={() => setDialog(null)}
          onPick={() => void step.pick(dialog)}
          onChoose={(path) => void step.choose(dialog, path)}
        />
      )}
    </div>
  );
}
