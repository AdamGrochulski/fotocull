/** A kept photo that has an ARW and isn't copied yet. */
export interface RawChoice {
  index: number;
  hash: string;
  /** Its ARW is copied too. */
  raw: boolean;
}

/**
 * What the "RAW for all" switch changes. On gives the ARW to the photos
 * without it and remembers them (`byAll`). Off takes it from those only, so
 * photos where it was chosen one by one keep it; when the switch gave nothing,
 * Off takes it from all.
 */
export function rawForAllChange(
  on: boolean,
  kept: readonly RawChoice[],
  byAll: ReadonlySet<string>,
): { indices: number[]; byAll: Set<string> } {
  if (on) {
    const without = kept.filter((k) => !k.raw);
    return { indices: without.map((k) => k.index), byAll: new Set([...byAll, ...without.map((k) => k.hash)]) };
  }
  const having = kept.filter((k) => k.raw);
  const given = having.filter((k) => byAll.has(k.hash));
  return { indices: (given.length > 0 ? given : having).map((k) => k.index), byAll: new Set() };
}
