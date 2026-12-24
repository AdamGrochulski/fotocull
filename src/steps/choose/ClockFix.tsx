import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../i18n";
import { formatOffset, nearHours, offsetFor } from "../../lib/clock";
import type { Clock } from "../../lib/event";
import { cameraKey, formatLocal, parseLocal } from "../../lib/labels";
import { useAppState } from "../../state/appStore";
import type { Photo } from "../../types/photo";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Field } from "../../ui/Field";
import { Switch } from "../../ui/Switch";
import "./ClockFix.css";

/** The offset of one camera's clock, from the time this photo was really
 * taken. Applies to every photo of that camera (T). */
export function ClockFix({ photo, onClose }: { photo: Photo; onClose: () => void }) {
  const { event, photos, updateEvent } = useAppState();
  const t = useT().event.clock;
  const key = cameraKey(photo.meta);
  const stored = event.clocks[key]?.offsetSec ?? 0;
  const exif = parseLocal(photo.meta?.capturedAt);
  const [typed, setTyped] = useState(() =>
    exif === undefined ? "" : formatLocal(exif + stored * 1000).time.slice(0, 5),
  );
  const [round, setRound] = useState(true);
  const input = useRef<HTMLInputElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    (input.current ?? close.current)?.focus();
    input.current?.select();
  }, []);

  const count = useMemo(() => photos.filter((p) => cameraKey(p.meta) === key).length, [photos, key]);
  const offset = exif === undefined ? undefined : offsetFor(exif, typed);
  const hours = offset === undefined ? undefined : nearHours(offset);
  const final = hours !== undefined && round ? hours : offset;
  const model = photo.meta?.model?.trim() || t.unknown;
  const serial = photo.meta?.serial?.trim();

  function save(value: number | undefined) {
    if (value === undefined) return;
    const clock: Clock | null =
      value === 0 ? null : { offsetSec: value, ...(photo.meta?.model ? { model: photo.meta.model } : {}), ...(serial ? { serial } : {}) };
    updateEvent({ clocks: { [key]: clock } });
    onClose();
  }

  return (
    <Dialog
      title={t.title}
      size="s"
      onClose={onClose}
      actions={
        <>
          {stored !== 0 && <Button onClick={() => save(0)}>{t.clear}</Button>}
          {exif === undefined ? (
            <Button ref={close} outline onClick={onClose}>
              {t.close}
            </Button>
          ) : (
            <Button variant="main" onClick={() => save(final)} disabled={final === undefined}>
              {t.save}
            </Button>
          )}
        </>
      }
    >
      <div className="clock">
        <p>
          {t.camera(model)}
          {serial && <span className="clock__quiet"> {t.serial(serial)}</span>}
        </p>
        {exif === undefined ? (
          <p className="clock__quiet">{t.noTime}</p>
        ) : (
          <>
            <Field
              ref={input}
              row
              label={t.real}
              title={t.realTitle}
              value={typed}
              onChange={(e) => setTyped(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                if (!e.repeat) save(final);
              }}
            />
            <dl>
              <dt>{t.exif}</dt>
              <dd>
                {formatLocal(exif).date} {formatLocal(exif).time}
              </dd>
              <dt>{t.offset}</dt>
              <dd>{final === undefined ? t.invalid : formatOffset(final)}</dd>
            </dl>
            {hours !== undefined && (
              <Switch checked={round} onChange={setRound}>
                {t.round(formatOffset(hours))}
              </Switch>
            )}
            <p className="clock__quiet">{t.applies(count)}</p>
          </>
        )}
      </div>
    </Dialog>
  );
}
