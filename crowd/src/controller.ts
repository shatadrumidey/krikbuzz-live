import { WebSocket } from "ws";
import { type Moment, readMoment } from "./parse.js";

/** One quiet connection that reads every ball in full, so the thousands of fans do not have to. */
export class Controller {
  latestSeq = 0;
  offset = 0;
  private ws: WebSocket | null = null;
  private listeners: Array<(m: Moment) => void> = [];

  constructor(private wsUrl: string, private match: string) {}

  onBall(fn: (m: Moment) => void): void { this.listeners.push(fn); }

  /** Starts at the newest ball and measures how far the server's clock is from ours. */
  async connect(latest: number): Promise<void> {
    this.latestSeq = latest;
    const ws = new WebSocket(`${this.wsUrl}/ws?matchId=${this.match}&since=${latest}`, { perMessageDeflate: false });
    this.ws = ws;
    const offsets: number[] = [];
    let pending = 0;
    ws.on("message", (data) => {
      const text = data.toString();
      const m = readMoment(text);
      if (m) {
        this.latestSeq = Math.max(this.latestSeq, m.seq);
        for (const l of this.listeners) l(m);
        return;
      }
      if (text.startsWith('{"type":"pong"')) {
        const p = JSON.parse(text) as { t: number; serverTime: number };
        const back = Date.now();
        offsets.push(p.serverTime - (p.t + back) / 2);
        pending--;
      }
    });
    await new Promise<void>((resolve, reject) => { ws.once("open", () => resolve()); ws.once("error", reject); });
    for (let i = 0; i < 7; i++) {
      pending++;
      ws.send(JSON.stringify({ type: "ping", t: Date.now() }));
      await new Promise((r) => setTimeout(r, 120));
    }
    for (let waited = 0; pending > 0 && waited < 3000; waited += 50) await new Promise((r) => setTimeout(r, 50));
    offsets.sort((a, b) => a - b);
    this.offset = offsets.length ? offsets[Math.floor(offsets.length / 2)]! : 0;
  }

  close(): void { this.ws?.close(1000); }
}
