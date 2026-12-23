type Held<T> = { at: number; rank: number; n: number; payload: T };

export type Timers = {
  set: (fn: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
};
const realTimers: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

/**
 * The one door every message passes through. Nothing reaches the screen, the page title or a notification
 * until the server's time has reached `at + delay`. With no delay everything passes at once.
 */
export class Gate<T> {
  private queue: Held<T>[] = [];
  private counter = 0;
  private timer: unknown = null;
  private delay = 0;

  constructor(private now: () => number, private release: (payload: T) => void, private timers: Timers = realTimers) {}

  get delayMs(): number { return this.delay; }
  get held(): number { return this.queue.length; }

  /** `rank` breaks ties at the same time: a ball comes before its commentary. */
  push(at: number, payload: T, rank = 0): void {
    const item: Held<T> = { at, rank, n: this.counter++, payload };
    let i = this.queue.length;
    while (i > 0 && this.before(item, this.queue[i - 1]!)) i--;
    this.queue.splice(i, 0, item);
    this.drain();
  }

  /** A smaller delay releases what is now due, in order. A bigger one only affects what comes next. */
  setDelay(ms: number): void {
    this.delay = Math.max(0, ms);
    this.drain();
  }

  stop(): void {
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
  }

  private before(a: Held<T>, b: Held<T>): boolean {
    return a.at !== b.at ? a.at < b.at : a.rank !== b.rank ? a.rank < b.rank : a.n < b.n;
  }

  private drain(): void {
    this.stop();
    for (;;) {
      const next = this.queue[0];
      if (!next || (this.delay > 0 && next.at + this.delay > this.now())) break;
      this.queue.shift();
      this.release(next.payload);
    }
    const next = this.queue[0];
    if (next) this.timer = this.timers.set(() => { this.timer = null; this.drain(); }, Math.max(1, next.at + this.delay - this.now()));
  }
}
