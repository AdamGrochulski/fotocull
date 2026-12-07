/** The same shape as `T`, for a translation: every text the English has, and
 * texts made from values take the same values. */
export type Shape<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => string
    ? (...args: A) => string
    : T[K] extends string
      ? string
      : Shape<T[K]>;
};

/** English: "1 photo", "2 photos". */
export function enPlural(n: number, one: string, other: string): string {
  return n === 1 ? one : other;
}

/**
 * Polish has three forms: 1 zdjęcie, 2-4 zdjęcia (also 22-24, 32-34...),
 * 5+ zdjęć (also 11-14 and 0). Fractions use the "few" form (1,5 GB).
 */
export function plPlural(n: number, one: string, few: string, many: string): string {
  if (!Number.isInteger(n)) return few;
  if (n === 1) return one;
  const tens = n % 100;
  const units = n % 10;
  if (units >= 2 && units <= 4 && !(tens >= 12 && tens <= 14)) return few;
  return many;
}
