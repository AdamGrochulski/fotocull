import { useEffect, useMemo, useRef, useState } from "react";
import { useAppState } from "../state/appStore";
import { cameraKey, formatLocal, parseLocal } from "../lib/labels";
import { formatOffset, nearHours, offsetFor } from "../lib/clock";
import type { Clock } from "../lib/event";
import type { Photo } from "../types/photo";
import { useT } from "../i18n";
import { Modal } from "./Modal";
import "./Labels.css";

/** When the photo was taken, after its camera's offset; click corrects it. */
export function CaptureTime({ photo, onFix }: { photo: Photo; onFix: () => void }) {
  const { event } = useAppState();
  const t = useT().event.clock;
  const exif = parseLocal(photo.meta?.capturedAt);
  if (exif === undefined) return null;
  const offset = event.clocks[cameraKey(photo.meta)]?.offsetSec ?? 0;
  const shown = formatLocal(exif + offset * 1000).time;
  const raw = formatLocal(exif).time;
  return (
    <button className="capture-time" onClick={onFix} title={t.timeTitle(`${formatLocal(exif).date} ${raw}`)}>
      {shown}
      {offset !== 0 && <span className="capture-time__raw"> ({t.cameraTime(raw)})</span>}
    </button>
  );
}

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
    <Modal
      className="picker clockfix"
      label={t.title}
      onClose={onClose}
      onKeyDown={(e) => {
        // On a button Enter presses that button.
        if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return;
        e.preventDefault();
        if (!e.repeat) save(final);
      }}
    >
      <div className="picker__title">{t.title}</div>
      <div className="clockfix__camera">
        {t.camera(model)}
        {serial && <span className="clockfix__serial"> {t.serial(serial)}</span>}
      </div>
      {exif === undefined ? (
        <p className="clockfix__note">{t.noTime}</p>
      ) : (
        <>
          <div className="clockfix__row">
            <span>{t.exif}</span>
            <span className="clockfix__mono">
              {formatLocal(exif).date} {formatLocal(exif).time}
            </span>
          </div>
          <label className="clockfix__row" title={t.realTitle}>
            <span>{t.real}</span>
            <input
              ref={input}
              className="picker__input clockfix__mono"
              value={typed}
              onChange={(e) => setTyped(e.currentTarget.value)}
            />
          </label>
          <div className="clockfix__row">
            <span>{t.offset}</span>
            <span className="clockfix__mono">{final === undefined ? t.invalid : formatOffset(final)}</span>
          </div>
          {hours !== undefined && (
            <label className="settings__choice">
              <input type="checkbox" checked={round} onChange={(e) => setRound(e.currentTarget.checked)} />
              <span>{t.round(formatOffset(hours))}</span>
            </label>
          )}
          <p className="clockfix__note">{t.applies(count)}</p>
        </>
      )}
      <div className="clockfix__actions">
        {stored !== 0 && (
          <button className="fc-btn" onClick={() => save(0)}>
            {t.clear}
          </button>
        )}
        {exif === undefined ? (
          <button ref={close} className="fc-btn" onClick={onClose}>
            {t.close}
          </button>
        ) : (
          <button className="fc-btn fc-btn--primary" onClick={() => save(final)} disabled={final === undefined}>
            {t.save}
          </button>
        )}
      </div>
    </Modal>
  );
}
