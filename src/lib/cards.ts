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

/** The cards found by one check. */
export interface FoundCards {
  /** Ordered by path. */
  cards: Card[];
  /** A drive has not answered yet, so there may be more. */
  busy: boolean;
}

/** After 5 s without a check, which itself takes up to 1.5 s, the backend
 * reads every volume again; polling must not, it would keep a disk awake. */
const POLL_MS = 2000;
/** How long "no card" waits for a drive that has not answered. */
const HOLD_MS = 4000;

/** The camera cards connected now. */
export async function findCards(): Promise<FoundCards> {
  return invoke<FoundCards>("find_cards");
}

const same = (a: Card[], b: Card[]) =>
  a.length === b.length &&
  a.every((c, i) => c.id === b[i].id && c.path === b[i].path && c.label === b[i].label);

/**
 * Watch for cards while the window is visible. `cb` gets the whole list after
 * the first check, also when it is empty, and then each time it changes. An
 * empty first list waits a few seconds for drives that are slow to answer. A
 * failed check keeps the last list. Returns a function that stops watching.
 *
 *     const [cards, setCards] = useState<Card[] | null>(null); // null: checking
 *     useEffect(() => watchCards(setCards), []);
 */
export function watchCards(cb: (cards: Card[]) => void): () => void {
  const start = performance.now();
  let last: Card[] | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let checking = false;
  let stopped = false;

  const check = async () => {
    clearTimeout(timer);
    if (checking || stopped || document.hidden) return;
    checking = true;
    const { cards, busy } = await findCards().catch(() => ({ cards: last ?? [], busy: false }));
    checking = false;
    if (stopped) return;
    // Before the callback, so one that throws does not end the watch.
    timer = setTimeout(check, POLL_MS);
    if (!last && !cards.length && busy && performance.now() - start < HOLD_MS) return;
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
