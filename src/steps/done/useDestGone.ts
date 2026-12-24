import { useEffect, useState } from "react";
import { checkFolders } from "../../lib/fs";

/** Whether the destination can't be found: looked up when the view opens, for
 * a new `version` (a copy ended) and when the window comes to the front (a
 * drive was plugged in). Only looks, writes nothing. */
export function useDestGone(destDir: string | null, version: string): boolean {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!destDir) return;
    let live = true;
    const look = () =>
      void checkFolders(null, destDir).then(
        ({ dest }) => live && setGone(!!dest && !(dest.exists && dest.isDir)),
        (e) => console.error("Destination check failed:", e),
      );
    look();
    window.addEventListener("focus", look);
    return () => {
      live = false;
      window.removeEventListener("focus", look);
    };
  }, [destDir, version]);
  return gone;
}
