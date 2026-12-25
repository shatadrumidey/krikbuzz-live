import { type AddressInfo } from "node:net";
import { type WebSocket, WebSocketServer } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import { Controller } from "./controller.js";

const ball = (seq: number) => JSON.stringify({ type: "ball", seq, over: 0, innings: 1, overEnd: false, wicket: null, runsBat: 1, inningsEnd: false, runEnd: false, bowledAt: "2026-12-25T10:00:00.000Z" });
const until = async (ok: () => boolean, ms = 6000) => { for (let waited = 0; !ok() && waited < ms; waited += 25) await new Promise((r) => setTimeout(r, 25)); };

const servers: WebSocketServer[] = [];
afterEach(() => { for (const s of servers.splice(0)) s.close(); });

/** A server that answers pings and sends one ball per connection: the next seq after the one the client asked to start from. */
function fakeServer(): { url: string; sockets: WebSocket[]; asked: number[] } {
  const wss = new WebSocketServer({ port: 0 });
  servers.push(wss);
  const sockets: WebSocket[] = [];
  const asked: number[] = [];
  wss.on("connection", (ws, req) => {
    const since = Number(new URL(req.url!, "http://x").searchParams.get("since"));
    asked.push(since);
    sockets.push(ws);
    ws.on("message", (d) => {
      const m = JSON.parse(d.toString()) as { type: string; t: number };
      if (m.type === "ping") ws.send(JSON.stringify({ type: "pong", t: m.t, serverTime: Date.now() }));
    });
    ws.send(ball(since + 1));
  });
  return { url: `ws://127.0.0.1:${(wss.address() as AddressInfo).port}`, sockets, asked };
}

describe("the controller connection", () => {
  it("comes back after its server closes and carries on from the last ball it saw", async () => {
    const s = fakeServer();
    const c = new Controller([s.url], "lab");
    const seen: number[] = [];
    c.onBall((m) => seen.push(m.seq));
    await c.connect(4);
    expect(seen).toEqual([5]);
    s.sockets[0]!.close(1012, "restarting");
    await until(() => c.latestSeq === 6);
    c.close();
    expect(s.asked).toEqual([4, 5]);
    expect(seen).toEqual([5, 6]);
  });

  it("keeps trying the next server when one is down", async () => {
    const up = fakeServer();
    const c = new Controller([up.url, "ws://127.0.0.1:1"], "lab");
    c.onBall(() => {});
    await c.connect(0);
    up.sockets[0]!.close(1012, "restarting");
    await until(() => up.asked.length >= 2 && c.latestSeq >= 2);
    c.close();
    expect(c.latestSeq).toBeGreaterThanOrEqual(2);
  });
});
