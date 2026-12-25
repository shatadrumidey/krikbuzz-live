import { WebSocket } from "ws";
import { HISTOGRAM_MAX_MS, NOT_LIVE } from "./config.js";
import { type Histogram, Int32Series, Uint16Series } from "./series.js";
import { fastBall } from "./parse.js";
import type { Rng } from "./rng.js";

export type Stats = {
  connectedNow: number;
  connectedMax: number;
  failedConnects: number;
  reconnects: number;
  serverClosed: number;
  catchUpMs: number[];
  http: Map<string, Map<number, number>>;
};

/** What every fan can see of the run. */
export type Env = {
  /** One address per server. A fan that loses its server tries the next, as a load balancer would. */
  wsUrls: string[];
  /** A fan keeps trying its own server instead of moving to the next one. */
  stay: boolean;
  url: string;
  match: string;
  rng: Rng;
  stats: Stats;
  liveDelay: Histogram;
  slowDelay: Histogram;
  /** server clock minus this machine's clock, in ms */
  offset: () => number;
  latestSeq: () => number;
  tokenFor: (fan: Fan) => string | null;
  stopped: () => boolean;
};

export class Fan {
  readonly seqs = new Int32Series();
  readonly delays = new Uint16Series();
  ws: WebSocket | null = null;
  seat = -1;
  seatKey = "";
  token: string | null = null;
  everConnected = false;
  connected = false;
  wantConnected = false;
  slow = false;
  reconnects = 0;
  private shift = 0;
  private catchUpUntil = 0;
  private catchUpStart = 0;
  private retryTimer: NodeJS.Timeout | null = null;
  readonly timers = new Set<NodeJS.Timeout>();

  constructor(readonly id: number, readonly type: string, private env: Env) {}

  get matchId(): string { return this.env.match; }

  /** since = 0 means a brand new fan; otherwise resume after the last ball seen. */
  open(): void {
    this.wantConnected = true;
    if (this.ws) return; // never two sockets for one fan
    const since = this.seqs.length ? this.seqs.last : 0;
    const key = this.seatKey ? `&seatKey=${encodeURIComponent(this.seatKey)}` : "";
    const ws = new WebSocket(`${this.env.wsUrls[(this.id + this.shift) % this.env.wsUrls.length]}/ws?matchId=${this.env.match}&since=${since}${key}`, { perMessageDeflate: false });
    this.ws = ws;
    this.catchUpUntil = this.env.latestSeq();
    this.catchUpStart = Date.now();
    let opened = false;
    ws.on("open", () => {
      opened = true;
      this.connected = true;
      if (this.everConnected) { this.reconnects++; this.env.stats.reconnects++; }
      this.everConnected = true;
      this.env.stats.connectedNow++;
      this.env.stats.connectedMax = Math.max(this.env.stats.connectedMax, this.env.stats.connectedNow);
    });
    ws.on("message", (data) => this.onMessage(data.toString()));
    ws.on("unexpected-response", () => { this.env.stats.failedConnects++; });
    ws.on("error", () => { if (!this.connected) this.env.stats.failedConnects++; });
    ws.on("close", () => {
      if (opened) this.env.stats.connectedNow--;
      if (this.ws !== ws) return;
      this.connected = false;
      if (opened && this.wantConnected) this.env.stats.serverClosed++;
      if (this.wantConnected && !this.env.stay) this.shift++;
      this.ws = null;
      if (this.wantConnected && !this.env.stopped()) this.retry(500 + this.env.rng() * 2500);
    });
  }

  private retry(ms: number): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => { this.retryTimer = null; if (this.wantConnected && !this.ws) this.open(); }, ms);
  }

  private onMessage(text: string): void {
    const ball = fastBall(text);
    if (!ball) {
      if (text.startsWith('{"type":"welcome"')) {
        const w = JSON.parse(text) as { seat: number; seatKey: string };
        this.seat = w.seat;
        this.seatKey = w.seatKey;
        if (this.seqs.length && this.seqs.last >= this.catchUpUntil) this.finishCatchUp();
      }
      return;
    }
    this.seqs.push(ball.seq);
    if (ball.seq <= this.catchUpUntil) {
      this.delays.push(NOT_LIVE);
      if (ball.seq === this.catchUpUntil) this.finishCatchUp();
      return;
    }
    this.finishCatchUp();
    const delay = Math.max(0, Date.now() + this.env.offset() - ball.bowledAt);
    this.delays.push(Math.min(delay, NOT_LIVE - 1));
    (this.slow ? this.env.slowDelay : this.env.liveDelay).add(Math.min(delay, HISTOGRAM_MAX_MS));
  }

  /** Time from connecting until the fan has every ball that existed when it connected. */
  private finishCatchUp(): void {
    if (!this.catchUpStart) return;
    this.env.stats.catchUpMs.push(Date.now() - this.catchUpStart);
    this.catchUpStart = 0;
  }

  /** Drops the connection without telling the server, like a phone in a tunnel. */
  drop(): void { this.ws?.terminate(); }

  /** Waits, then comes back with the last ball it saw. */
  dropFor(ms: number): void {
    if (!this.ws) return; // already offline
    this.wantConnected = false;
    this.ws?.terminate();
    const t = setTimeout(() => { this.timers.delete(t); if (!this.env.stopped()) this.open(); }, ms);
    this.timers.add(t);
  }

  after(ms: number, fn: () => void): void {
    const t = setTimeout(() => { this.timers.delete(t); if (!this.env.stopped()) fn(); }, ms);
    this.timers.add(t);
  }

  close(): void {
    this.wantConnected = false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.ws?.close(1000);
  }

  /** One HTTP call as this fan. The result is only counted, never trusted. */
  async call(label: string, method: "GET" | "POST", path: string, body?: unknown): Promise<number> {
    let status = 0;
    try {
      const res = await fetch(`${this.env.url}${path}`, {
        method,
        headers: { ...(body ? { "content-type": "application/json" } : {}), ...(this.token ? { authorization: `Bearer ${this.token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(8000),
      });
      status = res.status;
      await res.arrayBuffer();
    } catch { status = 0; }
    const byStatus = this.env.stats.http.get(label) ?? new Map<number, number>();
    byStatus.set(status, (byStatus.get(status) ?? 0) + 1);
    this.env.stats.http.set(label, byStatus);
    return status;
  }
}
