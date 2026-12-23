import type { ReactNode } from "react";
import { Icon } from "../../components/Icon";
import { useT } from "../../i18n";
import { keyLabel } from "../../lib/keys";
import { DECIDE_KEYS, type DecideKeys } from "../../lib/keyStyle";
import { BottomBar } from "../../shell/slots";
import { useAppState } from "../../state/appStore";
import { useSettings } from "../../state/settings";
import { Button } from "../../ui/Button";
import { Key } from "../../ui/Key";
import type { Decision } from "../../types/review";
import { OpenPhoto } from "./PhotoActions";
import "./Bar.css";

const nothing = () => {};

/**
 * The bottom bar of a photo or a clip: what it is, where in the session, and
 * the decision. The right side is always as wide as for a photo with all its
 * buttons, so nothing under the pointer moves from one photo to the next, to a
 * clip or while choosing what to compare.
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
  const keys = DECIDE_KEYS[useSettings().settings.keyStyle];
  return (
    <BottomBar>
      <div className="bar__info">{info}</div>
      {nav}
      <div className="bar__actions">
        <div className="bar__widest" style={{ visibility: "hidden" }} aria-hidden inert>
          <OpenPhoto decision={undefined} keys={keys} raw onRaw={nothing} onKeepOnly={nothing} onReject={nothing} onKeep={nothing} />
        </div>
        <div>{children}</div>
      </div>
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
  const { reviewTotal, videos } = useAppState();
  // As wide for the clips as for the photos.
  const digits = String(Math.max(reviewTotal, videos.length)).length;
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
      <span style={{ minWidth: `${2 * digits + 4}ch` }}>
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
  const t = useT().actions;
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
