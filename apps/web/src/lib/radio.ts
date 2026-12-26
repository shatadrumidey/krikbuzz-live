/** The innings show is sent as a recap with over 0. */
const SHOW = 0;

/** What waits behind the clip now playing: only the newest over clip. The long innings show plays only when asked for. */
export function enqueue<T extends { over: number }>(waiting: ReadonlyArray<T>, next: T): T[] {
  return next.over === SHOW ? [...waiting] : [next];
}
