import { useT } from "../../i18n";
import { Button } from "../../ui/Button";
import { Capped } from "./Capped";
import { reasonOf } from "./problems";
import type { Failed } from "./useCopyView";

/** Files that weren't copied, each with its reason. */
export function CopyErrors({
  failed,
  errors,
  onRetry,
}: {
  failed: readonly Failed[];
  /** What stopped the whole copy, as the backend says it. */
  errors: readonly string[];
  /** Copy only these again; left out when the main button does just that. */
  onRetry?: (hashes: string[]) => void;
}) {
  const t = useT().done;
  const rows = [
    ...errors.map((e, i) => ({ key: `run-${i}`, name: "", error: e })),
    ...failed.map((f) => ({ key: f.hash, name: f.name, error: f.error })),
  ];
  if (rows.length === 0) return null;
  return (
    <div className="copy-errors">
      <div className="copy-errors__head">
        <h3>{t.errors.title(rows.length)}</h3>
        {onRetry && failed.length > 0 && (
          <Button size="s" outline onClick={() => onRetry(failed.map((f) => f.hash))}>
            {t.copy.tryAgain}
          </Button>
        )}
      </div>
      <Capped className="copy-errors__list" items={rows} max={5}>
        {({ key, name, error }) => {
          const reason = reasonOf(error);
          return (
            <li key={key} title={error}>
              {name && <b>{name}</b>} {reason ? t.errors.reasons[reason] : error}
            </li>
          );
        }}
      </Capped>
    </div>
  );
}
