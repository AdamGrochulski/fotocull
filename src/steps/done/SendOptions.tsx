import { useState } from "react";
import { describeAdjust, isNoAdjust } from "../../lib/adjust";
import type { EventInfo } from "../../lib/event";
import { openDestFolder } from "../../lib/fs";
import { strip, type OrderedCategory } from "../../lib/labels";
import { categoryFileName, DEFAULT_PATTERN, defaultFileName, exportSettings, patternNumbers } from "../../lib/naming";
import { useAppState } from "../../state/appStore";
import { clearExport } from "../../state/exportJob";
import { useT } from "../../i18n";
import { Button, IconButton } from "../../ui/Button";
import { CommitField } from "../../ui/CommitField";
import { Switch } from "../../ui/Switch";
import { Capped } from "./Capped";
import { shortPath } from "./kept";
import { Outcome } from "./Outcome";
import type { ExportView } from "./useExport";

/** Everything about the export that is right as it is most of the time. */
export function SendOptions({ x }: { x: ExportView }) {
  const { destDir, event, updateEvent, categoryList } = useAppState();
  const t = useT();
  const ts = t.done.send;
  const { full, web, pattern, ascii } = exportSettings(event.info);
  const running = x.job.kind === "running";
  const [error, setError] = useState<string>();
  const plan = x.planLater;
  const shown = categoryList.filter((c) => plan?.counts[c.id]);
  const ownAdjusted = plan?.items.filter((i) => !isNoAdjust(event.photoAdjust[i.hash])).length ?? 0;

  function set(patch: { [K in keyof EventInfo]?: EventInfo[K] | null }) {
    clearExport();
    updateEvent({ event: patch });
  }

  return (
    <div className="send-options">
      <Group title={ts.sizes}>
        <Switch checked={web} disabled={running} onChange={(on) => set({ exportWeb: on ? null : false })}>
          {ts.web}
        </Switch>
        <p className="send-options__under">{ts.webHint}</p>
        <Switch checked={full} disabled={running} onChange={(on) => set({ exportFull: on ? null : false })}>
          {ts.full}
        </Switch>
      </Group>

      <Group title={ts.pattern}>
        <CommitField
          label={ts.pattern}
          hideLabel
          value={pattern}
          placeholder={DEFAULT_PATTERN}
          disabled={running}
          allowEmpty
          hint={ts.tokens}
          onCommit={(v) => set({ exportPattern: v.trim() && v.trim() !== DEFAULT_PATTERN ? v.trim() : null })}
        />
        {!patternNumbers(pattern) && <p className="send__problem">{ts.noNumber}</p>}
        <Switch
          checked={ascii}
          disabled={running}
          title={ts.asciiTitle}
          onChange={(on) => set({ exportAscii: on ? null : false })}
        >
          {ts.ascii}
        </Switch>
      </Group>

      {plan && shown.length > 0 && (
        <Group title={ts.names}>
          <Capped className="send-options__names" items={shown} max={4}>
            {(c) => <FolderName key={c.id} category={c} files={plan.names[c.id]} disabled={running} />}
          </Capped>
          {ownAdjusted > 0 && <p>{t.event.adjust.ownPhotos(ownAdjusted)}</p>}
        </Group>
      )}

      {(x.checking || x.dry) && (
        <Group title={ts.changes}>
          {x.dry ? <Outcome report={x.dry} dry /> : <p>{ts.checking}</p>}
          {x.plan && x.plan.notCopied > 0 && <p>{ts.notCopied(x.plan.notCopied)}</p>}
          {x.plan && x.plan.rawOnly > 0 && <p>{ts.noJpg(x.plan.rawOnly)}</p>}
        </Group>
      )}

      <Group title={ts.folder}>
        <p title={destDir ?? undefined}>{destDir && `${shortPath(destDir)} / export`}</p>
        <Button variant="link" onClick={() => void openDestFolder("export").catch((e) => setError(String(e)))}>
          {ts.open}
        </Button>
      </Group>

      <Group title={ts.retouch}>
        <p>{ts.retouchHint}</p>
        <Button variant="link" onClick={() => void openDestFolder("retouched").catch((e) => setError(String(e)))}>
          {ts.openRetouched}
        </Button>
      </Group>
      {error && <p className="send__problem">{error}</p>}
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="send-options__group">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

/** `{name}` of one category, with a file it makes and its correction. */
function FolderName({
  category: c,
  files: [first, last],
  disabled,
}: {
  category: OrderedCategory;
  files: [string, string];
  disabled: boolean;
}) {
  const { event, updateEvent } = useAppState();
  const t = useT();
  const adjust = event.adjust[c.id];

  function rename(typed: string) {
    const clean = typed.trim();
    const fileName = clean && clean !== defaultFileName(c) ? clean : undefined;
    if (fileName === c.fileName) return;
    clearExport();
    updateEvent({ categories: { [c.id]: { ...strip(c), fileName } } });
  }

  return (
    <li>
      <CommitField
        label={<span title={`export/${c.name}/`}>{c.name}</span>}
        value={categoryFileName(c)}
        placeholder={defaultFileName(c)}
        title={t.done.send.nameTitle}
        disabled={disabled}
        allowEmpty
        onCommit={rename}
      />
      <p className="send-options__file" title={first === last ? `${first}.jpg` : `${first}.jpg ... ${last}.jpg`}>
        {first}.jpg{first !== last && " ..."}
      </p>
      {adjust && (
        <p className="send-options__adjust" title={describeAdjust(adjust, t.event.adjust)}>
          {t.event.adjust.inExport}: {describeAdjust(adjust, t.event.adjust)}
          <IconButton
            icon="close"
            label={t.event.adjust.inExportRemove}
            onClick={() => updateEvent({ adjust: { [c.id]: null } })}
          />
        </p>
      )}
    </li>
  );
}
