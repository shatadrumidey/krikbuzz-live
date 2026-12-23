import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import { clientMessageSchema } from "@krikbuzz/shared";
import { SERVER_NAME } from "../config.js";
import type { Entry, MatchFeed } from "./feed.js";
import { SeatBook, makeSeatKey, readSeatKey } from "./seats.js";

export const MAX_BUFFERED_BYTES = 1_000_000;
export const HEARTBEAT_MS = 25_000;
export const MAX_FANS_PER_SERVER = 10_000;
const MAX_PAYLOAD_BYTES = 1024;

export type Client = {
  ws: WebSocket;
  seat: number;
  state: "catching_up" | "live";
  queue: Entry[];
  lastSent: number;
  alive: boolean;
};

export function sendBuf(c: Client, buf: Buffer): void {
  if (c.ws.readyState !== WebSocket.OPEN) return;
  if (c.ws.bufferedAmount > MAX_BUFFERED_BYTES) {
    c.ws.terminate(); // a slow reader would fill memory; it reconnects and replays
    return;
  }
  c.ws.send(buf, { binary: false });
}

export class Room {
  readonly clients = new Set<Client>();
  constructor(readonly feed: MatchFeed) {
    feed.subscribe((e) => {
      for (const c of this.clients) {
        if (c.state === "live") { sendBuf(c, e.buf); c.lastSent = e.seq; } else c.queue.push(e);
      }
    });
  }

  /** Broadcast any message that is not a ball. The bytes are made once. */
  broadcast(json: string): void {
    const buf = Buffer.from(json);
    for (const c of this.clients) if (c.state === "live") sendBuf(c, buf);
  }

  /**
   * The order is the whole trick: join first, then read history, then drain the queue.
   * Reading history before joining loses any ball bowled in between.
   */
  async attach(c: Client, since: number, hooks: { afterJoin?: () => Promise<void> } = {}): Promise<void> {
    this.clients.add(c);                         // 1. join; live balls now queue for this client
    if (hooks.afterJoin) await hooks.afterJoin();
    const missed = await this.feed.range(since); // 2. read what was missed
    for (const e of missed) {                    // 3. send it, in order
      if (c.ws.readyState !== WebSocket.OPEN) return this.detach(c);
      sendBuf(c, e.buf);
      c.lastSent = e.seq;
    }
    for (const e of c.queue) if (e.seq > c.lastSent) { sendBuf(c, e.buf); c.lastSent = e.seq; } // 4. queue, no repeats
    c.queue = [];
    for (const buf of this.feed.recentCommentary()) sendBuf(c, buf); // same tick as going live, so none can slip between
    c.state = "live";                            // 5. live
  }

  /** The broken order, kept only so a test can show the ball it loses. */
  async attachWrongOrderForTest(c: Client, since: number, betweenReadAndJoin: () => Promise<void>): Promise<void> {
    const missed = await this.feed.range(since);
    await betweenReadAndJoin();
    this.clients.add(c);
    for (const e of missed) { sendBuf(c, e.buf); c.lastSent = e.seq; }
    c.state = "live";
  }

  detach(c: Client): void { this.clients.delete(c); }
}

export class Hub {
  readonly rooms = new Map<string, Room>();
  readonly seats: SeatBook;
  private wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: MAX_PAYLOAD_BYTES });
  private heartbeat: NodeJS.Timeout | null = null;
  draining = false;

  constructor(feeds: MatchFeed[], seatBase: number, private log: (m: string) => void = () => {}, private onJoin: (matchId: string) => void = () => {}) {
    for (const f of feeds) this.rooms.set(f.matchId, new Room(f));
    this.seats = new SeatBook(seatBase);
  }

  get connected(): number {
    let n = 0;
    for (const r of this.rooms.values()) n += r.clients.size;
    return n;
  }

  listen(server: Server): void {
    server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      const url = new URL(req.url ?? "/", "http://x");
      if (url.pathname !== "/ws") { socket.destroy(); return; }
      this.wss.handleUpgrade(req, socket, head, (ws) => void this.onConnection(ws, url));
    });
    this.heartbeat = setInterval(() => {
      for (const room of this.rooms.values()) {
        for (const c of room.clients) {
          if (!c.alive) { c.ws.terminate(); continue; }
          c.alive = false;
          try { c.ws.ping(); } catch { /* closing */ }
        }
      }
    }, HEARTBEAT_MS);
  }

  private async onConnection(ws: WebSocket, url: URL): Promise<void> {
    const room = this.rooms.get(url.searchParams.get("matchId") ?? "");
    if (!room || this.draining) return void ws.close(room ? 1012 : 4404, room ? "restarting" : "unknown match");
    if (this.connected >= MAX_FANS_PER_SERVER) return void ws.close(1013, "full");

    const rawSince = url.searchParams.get("since");
    const parsed = rawSince === null ? 0 : Number(rawSince);
    let since = Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
    if (since === 0) since = room.feed.newFanSince();
    if (since > room.feed.latestSeq) since = room.feed.latestSeq;

    const seat = this.seats.take(readSeatKey(url.searchParams.get("seatKey")));
    if (seat < 0) return void ws.close(1013, "full");
    const client: Client = { ws, seat, state: "catching_up", queue: [], lastSent: since, alive: true };

    ws.on("pong", () => { client.alive = true; });
    ws.on("error", () => ws.terminate());
    ws.on("close", () => { room.detach(client); this.seats.release(seat); });
    ws.on("message", (data) => {
      client.alive = true;
      let msg: unknown;
      try { msg = JSON.parse(data.toString()); } catch { return; }
      const parsedMsg = clientMessageSchema.safeParse(msg);
      if (parsedMsg.success && parsedMsg.data.type === "ping") {
        ws.send(JSON.stringify({ type: "pong", t: parsedMsg.data.t, serverTime: Date.now() }));
      }
    });

    this.onJoin(room.feed.matchId);
    ws.send(JSON.stringify({
      type: "welcome", server: SERVER_NAME, seat, seatKey: makeSeatKey(seat),
      latestSeq: room.feed.latestSeq, serverTime: Date.now(),
    }));
    try {
      await room.attach(client, since);
    } catch (err) {
      this.log(`attach failed: ${(err as Error).message}`);
      ws.terminate();
    }
  }

  /** Tell every fan to come back in a moment, then stop. */
  async drain(): Promise<void> {
    this.draining = true;
    if (this.heartbeat) clearInterval(this.heartbeat);
    for (const room of this.rooms.values()) for (const c of room.clients) c.ws.close(1012, "restarting");
  }
}
