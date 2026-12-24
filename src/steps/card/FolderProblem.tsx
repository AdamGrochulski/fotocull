import type { FolderProblem as Problem } from "../../lib/folders";
import { useT } from "../../i18n";
import { shortPath } from "../../lib/paths";

/** Why a folder picked can't be used. */
export function FolderProblem({ path, problem }: { path: string; problem: Problem }) {
  const t = useT().card;
  return (
    <p className="card-problem" role="alert">
      <b title={path}>{shortPath(path)}</b>: {t.folder[problem]}
    </p>
  );
}
