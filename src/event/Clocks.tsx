import { useMemo } from "react";
import { formatOffset, parseOffset } from "../lib/clock";
import { cameraKey } from "../lib/labels";
import { useAppState } from "../state/appStore";
import { useT } from "../i18n";
import { CommitField } from "../ui/CommitField";

/** Every camera in the photos (and any with an offset saved), with its offset. */
export function Clocks() {
  const { event, photos, updateEvent } = useAppState();
  const { event: t, common } = useT();
  const cameras = useMemo(() => {
    const out = new Map<string, { model?: string; serial?: string; count: number }>();
    for (const p of photos) {
      if (!p.meta?.capturedAt) continue;
      const key = cameraKey(p.meta);
      const c = out.get(key) ?? { model: p.meta.model ?? undefined, serial: p.meta.serial ?? undefined, count: 0 };
      c.count++;
      out.set(key, c);
    }
    for (const [key, clock] of Object.entries(event.clocks)) {
      if (!out.has(key)) out.set(key, { model: clock.model, serial: clock.serial, count: 0 });
    }
    return [...out.entries()].sort((a, b) => b[1].count - a[1].count);
  }, [photos, event.clocks]);

  function set(key: string, { model, serial }: { model?: string; serial?: string }, text: string): void | false {
    const offsetSec = text.trim() ? parseOffset(text) : 0;
    if (offsetSec === undefined) return false;
    const clock = offsetSec === 0 ? null : { offsetSec, ...(model ? { model } : {}), ...(serial ? { serial } : {}) };
    updateEvent({ clocks: { [key]: clock } });
  }

  return (
    <section className="ev-part">
      <p className="ev-note">{cameras.length === 0 ? t.clocks.none : t.clocks.hint}</p>
      <ol className="ev-cats">
        {cameras.map(([key, c]) => {
          const offset = event.clocks[key]?.offsetSec ?? 0;
          const model = c.model?.trim() || t.clock.unknown;
          return (
            <li key={key} className="ev-clock">
              <span>
                {model} {c.serial && <span className="ev-note">{t.clock.serial(c.serial)}</span>}
              </span>
              <span className="ev-cat__count">{common.photos(c.count)}</span>
              <span className="ev-clock__label" aria-hidden>
                {t.clock.offset}
              </span>
              <CommitField
                label={`${t.clock.offset}: ${model}`}
                hideLabel
                title={t.clocks.offsetTitle}
                value={offset === 0 ? "" : formatOffset(offset)}
                placeholder={t.clocks.placeholder}
                allowEmpty
                onCommit={(text) => set(key, c, text)}
              />
            </li>
          );
        })}
      </ol>
    </section>
  );
}
