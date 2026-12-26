/** The innings show is sent as a recap with over 0. */
const SHOW = 0;

/** What waits behind the clip now playing: every innings show, and only the newest over clip. */
export function enqueue<T extends { over: number }>(waiting: ReadonlyArray<T>, next: T): T[] {
  return [...(next.over === SHOW ? waiting : waiting.filter((c) => c.over === SHOW)), next];
}
