import { invoke } from "@tauri-apps/api/core";

/** A connected camera card. */
export interface Card {
  /** Serial number or UUID of the card: the same when it is put in again,
   * different for another card at the same path. */
  id: string;
  /** Root of the volume, usable as the source folder. */
  path: string;
  /** Volume label, or null for a card without one. */
  label: string | null;
}

/** Well under 10 s: after a longer gap the backend reads every volume again,
 * which would keep an external disk awake. */
const POLL_MS = 2000;

/** The camera cards connected now, ordered by path. */
export async function findCards(): Promise<Card[]> {
  return invoke<Card[]>("find_cards");
}

const same = (a: Card[], b: Card[]) =>
  a.length === b.length &&
  a.every((c, i) => c.id === b[i].id && c.path === b[i].path && c.label === b[i].label);

/**
 * Watch for cards while the window is visible. `cb` gets the whole list after
 * the first check, also when it is empty, and then each time it changes. A
 * failed check keeps the last list. Returns a function that stops watching.
 *
 *     const [cards, setCards] = useState<Card[] | null>(null); // null: checking
 *     useEffect(() => watchCards(setCards), []);
 */
export function watchCards(cb: (cards: Card[]) => void): () => void {
  let last: Card[] | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let checking = false;
  let stopped = false;

  const check = async () => {
    clearTimeout(timer);
    if (checking || stopped || document.hidden) return;
    checking = true;
    const cards = await findCards().catch(() => last ?? []);
    checking = false;
    if (stopped) return;
    // Before the callback, so one that throws does not end the watch.
    timer = setTimeout(check, POLL_MS);
    if (!last || !same(cards, last)) {
      last = cards;
      cb(cards);
    }
  };

  document.addEventListener("visibilitychange", check);
  void check();
  return () => {
    stopped = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", check);
  };
}
