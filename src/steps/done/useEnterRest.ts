import { useEffect, useRef } from "react";
import { enterIsDown } from "../../lib/keys";

const REST_MS = 700;

/**
 * Whether Enter should do nothing yet. The last decision opens Done under the
 * user's fingers (`opened`), and one more Enter must not start the copy. Another
 * key, a pointer press or a while without Enter ends it.
 */
export function useEnterRest(opened: boolean): () => boolean {
  const rests = useRef(opened);
  useEffect(() => {
    if (!rests.current) return;
    let timer = 0;
    const end = () => void (rests.current = false);
    const wait = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(end, REST_MS);
    };
    const onDown = (e: KeyboardEvent) => {
      if (e.key === "Enter") window.clearTimeout(timer);
      else if (!e.repeat) end();
    };
    const onUp = (e: KeyboardEvent) => void (e.key === "Enter" && wait());
    document.addEventListener("keydown", onDown, true);
    document.addEventListener("keyup", onUp, true);
    document.addEventListener("pointerdown", end, true);
    window.addEventListener("blur", wait);
    if (!enterIsDown()) wait();
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onDown, true);
      document.removeEventListener("keyup", onUp, true);
      document.removeEventListener("pointerdown", end, true);
      window.removeEventListener("blur", wait);
    };
  }, []);
  return () => rests.current;
}
