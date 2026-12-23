import type { ReactNode } from "react";
import { Icon } from "../../components/Icon";
import { useT } from "../../i18n";
import { keyLabel } from "../../lib/keys";
import type { DecideKeys } from "../../lib/keyStyle";
import { BottomBar } from "../../shell/slots";
import { Button } from "../../ui/Button";
import { Key } from "../../ui/Key";
import type { Decision } from "../../types/review";
import "./Bar.css";

/**
 * The bottom bar of a photo or a clip: what it is, where in the session, and
 * the decision. The right side keeps its width, so nothing under the pointer
 * moves from one photo to the next.
 */
export function Bar({
  info,
  nav,
  children,
}: {
  info: ReactNode;
  nav: ReactNode;
  children: ReactNode;
}) {
  return (
    <BottomBar>
      <div className="bar__info">{info}</div>
      {nav}
      <div className="bar__actions">{children}</div>
    </BottomBar>
  );
}

/** Previous, "12 of 48", next: they never decide. */
export function BarNav({
  number,
  total,
  keys,
  onPrevious,
  onNext,
}: {
  /** 0 for a photo from an earlier session. */
  number: number;
  total: number;
  keys: DecideKeys;
  /** Left out at the first. */
  onPrevious?: () => void;
  /** Left out at the last. */
  onNext?: () => void;
}) {
  const t = useT().choose.nav;
  const button = (dir: "previous" | "next", run?: () => void) => {
    const key = keys[dir][0];
    return (
      <button
        type="button"
        className="bar__move"
        onClick={run}
        disabled={!run}
        aria-label={t[dir]}
        title={t.moveTitle(t[dir], keyLabel(key))}
      >
        {key.startsWith("Arrow") ? <Icon name={dir === "previous" ? "left" : "right"} /> : <Key k={key} />}
      </button>
    );
  };
  return (
    <div className="bar__nav">
      {button("previous", onPrevious)}
      <span style={{ minWidth: `${2 * String(total).length + 4}ch` }}>
        {number > 0 ? t.of(number, total) : t.earlier}
      </span>
      {button("next", onNext)}
    </div>
  );
}

/** Reject and Keep, the present decision marked. */
export function Verdict({
  decision,
  keys,
  size,
  onReject,
  onKeep,
}: {
  decision: Decision | undefined;
  /** Left out: no keys drawn (a compared photo the keys don't act on). */
  keys?: DecideKeys;
  size?: "s" | "m";
  onReject: () => void;
  onKeep: () => void;
}) {
  const t = useT().choose;
  return (
    <>
      <Button size={size} variant="reject" keys={keys?.reject[0]} pressed={decision?.kind === "reject"} onClick={onReject}>
        {t.reject}
      </Button>
      <Button size={size} variant="keep" keys={keys?.keep[0]} pressed={decision?.kind === "accept"} onClick={onKeep}>
        {t.keep}
      </Button>
    </>
  );
}
