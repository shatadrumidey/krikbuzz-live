import { WebSocket } from "ws";
import { type Moment, readMoment } from "./parse.js";

const RECONNECT_MS = 500;

/**
 * One quiet connection that reads every ball in full, so the thousands of fans do not have to.
 * If its server closes (a restart, a deploy) it comes back from the last ball it saw, on the next server in the list,
 * because latestSeq decides which balls count as live for every fan.
 */
export class Controller {
  latestSeq = 0;
  offset = 0;
  private ws: WebSocket | null = null;
  private listeners: Array<(m: Moment) => void> = [];
  private offsets: number[] = [];
  private pending = 0;
  private turn = 0;
  private closing = false;

  constructor(private wsUrls: string[], private match: string) {}

  onBall(fn: (m: Moment) => void): void { this.listeners.push(fn); }

  private open(since: number): WebSocket {
    const url = this.wsUrls[this.turn % this.wsUrls.length]!;
    const ws = new WebSocket(`${url}/ws?matchId=${this.match}&since=${since}`, { perMessageDeflate: false });
    this.ws = ws;
    ws.on("message", (data) => this.onMessage(data.toString()));
    ws.on("error", () => {});
    ws.on("close", () => {
      if (this.ws !== ws || this.closing) return;
      this.turn++;
      setTimeout(() => { if (!this.closing) this.open(this.latestSeq); }, RECONNECT_MS);
    });
    return ws;
  }

  private onMessage(text: string): void {
    const m = readMoment(text);
    if (m) {
      this.latestSeq = Math.max(this.latestSeq, m.seq);
      for (const l of this.listeners) l(m);
      return;
    }
    if (text.startsWith('{"type":"pong"')) {
      const p = JSON.parse(text) as { t: number; serverTime: number };
      const back = Date.now();
      this.offsets.push(p.serverTime - (p.t + back) / 2);
      this.pending--;
    }
  }

  /** Starts at the newest ball and measures how far the server's clock is from ours. */
  async connect(latest: number): Promise<void> {
    this.latestSeq = latest;
    const ws = this.open(latest);
    await new Promise<void>((resolve, reject) => { ws.once("open", () => resolve()); ws.once("error", reject); });
    for (let i = 0; i < 7; i++) {
      this.pending++;
      ws.send(JSON.stringify({ type: "ping", t: Date.now() }));
      await new Promise((r) => setTimeout(r, 120));
    }
    for (let waited = 0; this.pending > 0 && waited < 3000; waited += 50) await new Promise((r) => setTimeout(r, 50));
    this.offsets.sort((a, b) => a - b);
    this.offset = this.offsets.length ? this.offsets[Math.floor(this.offsets.length / 2)]! : 0;
  }

  close(): void {
    this.closing = true;
    this.ws?.close(1000);
  }
}
