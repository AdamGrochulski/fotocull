import { useCallback, useRef } from "react";

/** The latest `fn` behind a function that never changes, for memoised parts. */
export function useStable<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void {
  const latest = useRef(fn);
  latest.current = fn;
  return useCallback((...args: A) => latest.current(...args), []);
}
