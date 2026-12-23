import { useT } from "../../i18n";
import type { DecideKeys } from "../../lib/keyStyle";
import type { CopyStatus, EarlierStatus } from "../../state/appStore";
import type { Decision } from "../../types/review";
import { Button } from "../../ui/Button";
import { Switch } from "../../ui/Switch";
import { Verdict } from "./Bar";

/** Takes its place also when it isn't there: the bar must not jump from one
 * photo to the next. */
const placeOf = (there: boolean) => ({ visibility: there ? undefined : ("hidden" as const) });

/** The right side of the bar for a photo that can be decided. */
export function OpenPhoto({
  decision,
  keys,
  raw,
  onRaw,
  onKeepOnly,
  onReject,
  onKeep,
}: {
  decision: Decision | undefined;
  keys: DecideKeys;
  /** The RAW switch; null for a photo without a RAW to add. */
  raw: boolean | null;
  onRaw: (on: boolean) => void;
  /** Left out for a photo that isn't in a burst. */
  onKeepOnly?: () => void;
  onReject: () => void;
  onKeep: () => void;
}) {
  const t = useT().choose;
  return (
    <>
      <span style={placeOf(raw !== null)}>
        <Switch checked={!!raw} onChange={onRaw} disabled={raw === null} title={t.raw.title}>
          RAW
        </Switch>
      </span>
      <span style={placeOf(!!onKeepOnly)}>
        <Button variant="keepQuiet" keys="Enter" onClick={onKeepOnly} disabled={!onKeepOnly} title={t.burst.onlyTitle}>
          {t.burst.only}
        </Button>
      </span>
      <Verdict decision={decision} keys={keys} onReject={onReject} onKeep={onKeep} />
    </>
  );
}

/** The copy has it: nothing to decide any more. */
export function CopyNote({ copy }: { copy: CopyStatus }) {
  const t = useT().choose.final;
  return <Words>{copy === "copied" ? t.copied : t.copying}</Words>;
}

/** For a photo from an earlier session. An earlier reject can come back, a missing RAW can be added. */
export function EarlierPhoto({
  earlier,
  queued,
  keepKey,
  onRestore,
  onKeep,
  onAddRaw,
}: {
  earlier: EarlierStatus;
  /** Its RAW goes with the next copy. */
  queued: boolean;
  keepKey: string;
  onRestore: () => void;
  onKeep: () => void;
  onAddRaw: () => void;
}) {
  const { choose, actions } = useT();
  const t = choose.final;
  if (earlier === "copied") return <Words>{t.copiedEarlier}</Words>;
  if (earlier === "noRaw") {
    return (
      <div className="bar__final">
        <span>{t.noRaw}</span>
        <Button outline={!queued} keys="R" pressed={queued} onClick={onAddRaw} title={t.addRawTitle}>
          {queued ? t.rawQueued : actions.addRaw}
        </Button>
      </div>
    );
  }
  return (
    <div className="bar__final">
      <span>{t.rejected}</span>
      <Button outline onClick={onRestore} title={t.restoreTitle}>
        {actions.restore}
      </Button>
      <Button variant="keep" keys={keepKey} onClick={onKeep} title={t.keepTitle}>
        {actions.keep}
      </Button>
    </div>
  );
}

function Words({ children }: { children: string }) {
  return (
    <div className="bar__final">
      <span>{children}</span>
    </div>
  );
}
