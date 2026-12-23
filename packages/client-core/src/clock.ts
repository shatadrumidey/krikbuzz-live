const KEEP_SAMPLES = 12;
/** A welcome message has no round trip to measure, so assume the worst until a ping answers. */
const WELCOME_RTT_GUESS_MS = 2000;

/** The server's clock as this phone sees it. Every TV Sync decision uses this, never the phone's own clock alone. */
export class ServerClock {
  private samples: Array<{ rtt: number; offset: number }> = [];
  constructor(private local: () => number = Date.now) {}

  /** From a ping/pong: we sent at `sentAt`, the server stamped `serverTime`, we got it back at `receivedAt`. */
  addPong(serverTime: number, sentAt: number, receivedAt: number): void {
    this.add({ rtt: Math.max(0, receivedAt - sentAt), offset: serverTime - (sentAt + receivedAt) / 2 });
  }

  addWelcome(serverTime: number, receivedAt = this.local()): void {
    this.add({ rtt: WELCOME_RTT_GUESS_MS, offset: serverTime - receivedAt });
  }

  private add(s: { rtt: number; offset: number }): void {
    this.samples.push(s);
    if (this.samples.length > KEEP_SAMPLES) this.samples.shift();
  }

  /** The sample with the shortest round trip is the least wrong. */
  get offset(): number {
    let best: { rtt: number; offset: number } | null = null;
    for (const s of this.samples) if (!best || s.rtt < best.rtt) best = s;
    return best?.offset ?? 0;
  }

  now(): number { return this.local() + this.offset; }
}
