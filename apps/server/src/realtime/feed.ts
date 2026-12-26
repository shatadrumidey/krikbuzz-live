import type { Ball } from "@krikbuzz/shared";

export type Entry = { seq: number; runId: number; json: string; buf: Buffer };

export const toEntry = (json: string, seq: number, runId: number): Entry => ({ seq, runId, json, buf: Buffer.from(json) });

/** Where balls live for good. Postgres in production, an array in tests. */
export interface BallStore {
  after(matchId: string, since: number, limit?: number): Promise<Entry[]>;
  latest(matchId: string, count: number): Promise<Entry[]>;
  maxSeq(matchId: string): Promise<number>;
  runStarts(matchId: string): Promise<Array<{ runId: number; firstSeq: number }>>;
}

export const FEED_BUFFER_BALLS = 1000;
export const POLL_MS = 3000;

type Listener = (e: Entry) => void;

/** The balls of one match, in memory, in order, with no gaps. Everything the hub sends comes from here. */
export class MatchFeed {
  private buffer: Entry[] = [];
  private chain: Promise<void> = Promise.resolve();
  private runStarts = new Map<number, number>();
  private listeners = new Set<Listener>();
  latestSeq = 0;
  latestRunId = 0;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    readonly matchId: string,
    private store: BallStore,
    private log: (m: string) => void = () => {},
    private bufferSize = FEED_BUFFER_BALLS,
  ) {}

  async load(): Promise<void> {
    const recent = await this.store.latest(this.matchId, this.bufferSize);
    this.buffer = recent;
    const last = recent[recent.length - 1];
    this.latestSeq = last?.seq ?? 0;
    this.latestRunId = last?.runId ?? 0;
    for (const r of await this.store.runStarts(this.matchId)) this.runStarts.set(r.runId, r.firstSeq);
  }

  startPolling(): void {
    this.timer = setInterval(() => void this.poll().catch(() => {}), POLL_MS);
  }
  stopPolling(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Catches any ball Redis dropped, including the very last one. */
  async poll(): Promise<void> {
    const max = await this.store.maxSeq(this.matchId);
    if (max > this.latestSeq) await this.fillThrough(max);
  }

  private async fillThrough(max: number): Promise<void> {
    await this.enqueue(async () => {
      if (max <= this.latestSeq) return;
      const missing = await this.store.after(this.matchId, this.latestSeq);
      for (const e of missing) this.push(e);
    });
  }

  /** Takes a ball from Redis. Fills any gap from the store first so order is never broken. */
  ingest(e: Entry): Promise<void> {
    return this.enqueue(async () => {
      if (e.seq <= this.latestSeq) return;
      if (e.seq > this.latestSeq + 1) {
        this.log(`${this.matchId}: gap before seq ${e.seq}, loading ${this.latestSeq + 1}..${e.seq - 1}`);
        const missing = await this.store.after(this.matchId, this.latestSeq);
        for (const m of missing) if (m.seq < e.seq) this.push(m);
      }
      if (e.seq === this.latestSeq + 1) this.push(e);
    });
  }

  private enqueue(fn: () => Promise<void>): Promise<void> {
    const run = this.chain.then(fn);
    this.chain = run.catch(() => {});
    return run;
  }

  private push(e: Entry): void {
    if (e.seq !== this.latestSeq + 1 && this.latestSeq !== 0) return;
    this.buffer.push(e);
    if (this.buffer.length > this.bufferSize) this.buffer.splice(0, this.buffer.length - this.bufferSize);
    this.latestSeq = e.seq;
    this.latestRunId = e.runId;
    if (!this.runStarts.has(e.runId)) this.runStarts.set(e.runId, e.seq);
    for (const l of this.listeners) l(e);
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  /** Every ball with seq > since, in order. Memory first; the store only when the phone is far behind. */
  async range(since: number): Promise<Entry[]> {
    if (since >= this.latestSeq) return [];
    const first = this.buffer[0];
    if (first && first.seq <= since + 1) return this.buffer.slice(since + 1 - first.seq);
    // the store answers a page at a time, so read until the pages reach what memory holds
    const fromStore: Entry[] = [];
    let at = since;
    while (at + 1 < (this.buffer[0]?.seq ?? Infinity)) {
      const page = await this.store.after(this.matchId, at);
      if (page.length === 0) break;
      for (const e of page) fromStore.push(e);
      at = fromStore[fromStore.length - 1]!.seq;
    }
    const tail = this.buffer.filter((e) => e.seq > at);
    return [...fromStore, ...tail];
  }

  private lines = new Map<number, Buffer>();

  /** Keeps the newest few commentary lines so a fan who just joined sees words under the latest balls. */
  noteCommentary(seq: number, json: string): void {
    this.lines.set(seq, Buffer.from(json));
    for (const k of this.lines.keys()) if (k < seq - 5) this.lines.delete(k);
  }

  /** Commentary for the last two balls, oldest first. */
  recentCommentary(): Buffer[] {
    return [...this.lines].filter(([seq]) => seq > this.latestSeq - 2 && seq <= this.latestSeq).sort((a, b) => a[0] - b[0]).map(([, b]) => b);
  }

  private runCache: { seq: number; balls: Ball[] } | null = null;

  /** Parsed balls of the newest run, cached until a new ball lands. Ask the match reads only this. */
  currentRunBalls(): Ball[] {
    if (this.runCache?.seq === this.latestSeq) return this.runCache.balls;
    const balls = this.buffer.filter((e) => e.runId === this.latestRunId).map((e) => JSON.parse(e.json) as Ball);
    this.runCache = { seq: this.latestSeq, balls };
    return balls;
  }

  /** since value for a brand new fan: start at the first ball of the previous run. */
  newFanSince(): number {
    const prev = this.runStarts.get(this.latestRunId - 1);
    const first = prev ?? this.runStarts.get(this.latestRunId) ?? 1;
    return Math.max(0, first - 1);
  }
}

export function rowToJson(matchId: string, seq: number, runId: number, payload: unknown, bowledAt: Date): string {
  const ball = { type: "ball", matchId, seq, runId, ...(payload as object), bowledAt: bowledAt.toISOString() } as Ball;
  return JSON.stringify(ball);
}
