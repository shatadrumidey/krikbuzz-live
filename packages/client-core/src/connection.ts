import { type ServerMessage, serverMessageSchema } from "@krikbuzz/shared";
import type { ServerClock } from "./clock.js";
import type { Timers } from "./gate.js";
import type { LiveStore } from "./store.js";

const BACKOFF_FIRST_MS = 500;
const BACKOFF_MAX_MS = 15_000;
const PING_EVERY_MS = 10_000;
const PONG_WAIT_MS = 8_000;
const CLOSE_UNKNOWN_MATCH = 4404;
const NORMAL_CLOSE = 1000;

export type ConnectionStatus = "connecting" | "live" | "reconnecting" | "not_found";

export type SocketHandlers = { open(): void; message(text: string): void; close(code: number): void };
export type SocketHandle = { send(text: string): void; close(code?: number): void };
/** The only thing that touches a real WebSocket, so tests can use a fake one. */
export type OpenSocket = (url: string, handlers: SocketHandlers) => SocketHandle;

const realTimers: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

export type ConnectionOptions = {
  /** For example wss://example.org/ws */
  endpoint: string;
  matchId: string;
  store: Pick<LiveStore, "receive">;
  clock: Pick<ServerClock, "addPong">;
  open: OpenSocket;
  /** The last ball already on this phone, so a reload asks only for newer ones. */
  since?: number;
  timers?: Timers;
  random?: () => number;
  now?: () => number;
};

/**
 * One socket for one match, kept outside React. It resumes from the last ball it saw (with the seat key it was given),
 * waits longer after each failed try, never shows a ball that skips a number, and treats a ping with no answer as a dead line.
 */
export class LiveConnection {
  status: ConnectionStatus = "connecting";
  lastSeq: number;
  seatKey: string | null = null;
  /** How many times a skipped ball made it reconnect. */
  gaps = 0;
  private socket: SocketHandle | null = null;
  private generation = 0;
  private attempt = 0;
  private stopped = false;
  private everLive = false;
  private retryTimer: unknown = null;
  private pingTimer: unknown = null;
  private pongTimer: unknown = null;
  private listeners = new Set<() => void>();
  private timers: Timers;
  private random: () => number;
  private now: () => number;

  constructor(private o: ConnectionOptions) {
    this.lastSeq = o.since ?? 0;
    this.timers = o.timers ?? realTimers;
    this.random = o.random ?? Math.random;
    this.now = o.now ?? Date.now;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.generation++;
    this.clearTimers();
    this.socket?.close(NORMAL_CLOSE);
    this.socket = null;
  }

  /** The browser came back online or the tab became visible: do not wait out the rest of the delay. */
  nudge(): void {
    if (this.stopped || this.status === "live" || this.status === "not_found" || this.socket) return;
    this.connect();
  }

  private connect(): void {
    this.clearTimers();
    const params = new URLSearchParams({ matchId: this.o.matchId, since: String(this.lastSeq) });
    if (this.seatKey) params.set("seatKey", this.seatKey);
    const generation = ++this.generation;
    const mine = (run: () => void) => () => { if (generation === this.generation) run(); };
    this.socket = this.o.open(`${this.o.endpoint}?${params.toString()}`, {
      open: mine(() => this.startPinging()),
      message: (text) => { if (generation === this.generation) this.onText(text); },
      close: (code) => { if (generation === this.generation) this.onClose(code); },
    });
  }

  private onText(text: string): void {
    let raw: unknown;
    try { raw = JSON.parse(text); } catch { return; }
    const parsed = serverMessageSchema.safeParse(raw);
    if (!parsed.success) return;
    const msg: ServerMessage = parsed.data;
    switch (msg.type) {
      case "welcome":
        this.seatKey = msg.seatKey;
        this.attempt = 0;
        this.everLive = true;
        this.setStatus("live");
        break;
      case "pong":
        this.o.clock.addPong(msg.serverTime, msg.t, this.now());
        if (this.pongTimer) this.timers.clear(this.pongTimer);
        this.pongTimer = null;
        return;
      case "ball":
        if (this.lastSeq > 0 && msg.seq > this.lastSeq + 1) {
          this.gaps++;
          this.reconnectNow();
          return;
        }
        this.lastSeq = Math.max(this.lastSeq, msg.seq);
        break;
      default:
        break;
    }
    this.o.store.receive(msg);
  }

  private onClose(code: number): void {
    this.clearTimers();
    this.socket = null;
    if (this.stopped) return;
    if (code === CLOSE_UNKNOWN_MATCH) { this.setStatus("not_found"); return; }
    this.setStatus(this.everLive ? "reconnecting" : "connecting");
    const step = Math.min(BACKOFF_MAX_MS, BACKOFF_FIRST_MS * 2 ** this.attempt);
    this.attempt++;
    this.retryTimer = this.timers.set(() => { this.retryTimer = null; this.connect(); }, step * (0.5 + 0.5 * this.random()));
  }

  private reconnectNow(): void {
    this.generation++;
    this.clearTimers();
    this.socket?.close();
    this.socket = null;
    if (!this.stopped) this.connect();
  }

  private startPinging(): void {
    const ping = () => {
      this.socket?.send(JSON.stringify({ type: "ping", t: this.now() }));
      if (!this.pongTimer) this.pongTimer = this.timers.set(() => { this.pongTimer = null; this.reconnectNow(); }, PONG_WAIT_MS);
      this.pingTimer = this.timers.set(ping, PING_EVERY_MS);
    };
    ping();
  }

  private clearTimers(): void {
    for (const h of [this.retryTimer, this.pingTimer, this.pongTimer]) if (h) this.timers.clear(h);
    this.retryTimer = this.pingTimer = this.pongTimer = null;
  }

  private setStatus(next: ConnectionStatus): void {
    if (this.status === next) return;
    this.status = next;
    for (const l of this.listeners) l();
  }
}
