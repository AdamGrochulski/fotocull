import { Icon } from "../../components/Icon";
import type { FolderRow } from "./useFolderRows";

/** Folders one under another; a click chooses one. */
export function FolderRows({
  label,
  rows,
  disabled,
  title,
  onChoose,
}: {
  label: string;
  rows: FolderRow[];
  disabled?: boolean;
  /** Why they are disabled. */
  title?: string;
  onChoose: (path: string) => void;
}) {
  return (
    <ul className="card-rows" aria-label={label}>
      {rows.map((r) => (
        <li key={r.path}>
          <button
            type="button"
            className="card-rows__row"
            disabled={disabled}
            title={title ?? r.path}
            onClick={() => onChoose(r.path)}
          >
            <Icon name={r.icon} />
            <span className="card-rows__name">{r.name}</span>
            <span className="card-rows__path">{r.path}</span>
            {r.note && <span className={r.error ? "card-rows__note is-error" : "card-rows__note"}>{r.note}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}
