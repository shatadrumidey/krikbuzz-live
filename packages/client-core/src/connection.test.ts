import { describe, expect, it } from "vitest";
import type { ServerMessage } from "@krikbuzz/shared";
import { LiveConnection, type OpenSocket, type SocketHandlers } from "./connection.js";
import type { Timers } from "./gate.js";

/** Timers that only move when the test says so. */
function fakeTimers() {
  let now = 0;
  let next = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const timers: Timers = {
    set: (fn, ms) => { const id = next++; pending.set(id, { at: now + ms, fn }); return id; },
    clear: (h) => { pending.delete(h as number); },
  };
  return {
    timers,
    now: () => now,
    get waiting() { return [...pending.values()].map((p) => p.at - now).sort((a, b) => a - b); },
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = [...pending.entries()].filter(([, p]) => p.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        pending.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = end;
    },
  };
}

type FakeSocket = { url: string; sent: string[]; closedWith: number | null; handlers: SocketHandlers };

function setup(opts: { since?: number; random?: () => number } = {}) {
  const t = fakeTimers();
  const sockets: FakeSocket[] = [];
  const open: OpenSocket = (url, handlers) => {
    const s: FakeSocket = { url, sent: [], closedWith: null, handlers };
    sockets.push(s);
    return { send: (text) => s.sent.push(text), close: (code) => { s.closedWith = code ?? 1000; } };
  };
  const received: ServerMessage[] = [];
  const pongs: Array<[number, number, number]> = [];
  const conn = new LiveConnection({
    endpoint: "wss://example.test/ws", matchId: "demo", since: opts.since, open, timers: t.timers, random: opts.random ?? (() => 1), now: t.now,
    store: { receive: (m) => received.push(m) },
    clock: { addPong: (serverTime, sentAt, receivedAt) => pongs.push([serverTime, sentAt, receivedAt]) },
  });
  const last = () => sockets[sockets.length - 1]!;
  const send = (s: FakeSocket, msg: object) => s.handlers.message(JSON.stringify(msg));
  const welcome = (s: FakeSocket, extra: object = {}) => send(s, { type: "welcome", server: "server-1", seat: 7, seatKey: "key-7", latestSeq: 0, serverTime: 1000, ...extra });
  const ball = (seq: number) => ({ type: "ball", matchId: "demo", seq, runId: 1, innings: 1, over: 1, ballInOver: seq, overLabel: "0." + seq, legal: true, striker: "A", nonStriker: "B", bowler: "C", runsBat: 1, extras: 0, extraType: null, wicket: null, shot: "cut", zone: "point", speedKph: 120, overEnd: false, inningsEnd: false, runEnd: false, score: { runs: seq, wickets: 0, legalBalls: seq, target: null }, bowledAt: "2026-12-25T10:00:00.000Z" });
  return { t, sockets, received, pongs, conn, last, send, welcome, ball };
}

describe("the live connection", () => {
  it("connects for the match, from the last ball it already has, and goes live on welcome", () => {
    const x = setup({ since: 40 });
    x.conn.start();
    expect(x.last().url).toBe("wss://example.test/ws?matchId=demo&since=40");
    expect(x.conn.status).toBe("connecting");
    x.last().handlers.open();
    x.welcome(x.last());
    expect(x.conn.status).toBe("live");
    expect(x.received.map((m) => m.type)).toEqual(["welcome"]);
  });

  it("passes balls on and comes back from the last ball it saw, with its seat key", () => {
    const x = setup();
    x.conn.start();
    x.last().handlers.open();
    x.welcome(x.last());
    x.send(x.last(), x.ball(1));
    x.send(x.last(), x.ball(2));
    expect(x.conn.lastSeq).toBe(2);
    x.last().handlers.close(1012);
    expect(x.conn.status).toBe("reconnecting");
    x.t.advance(500);
    expect(x.last().url).toBe("wss://example.test/ws?matchId=demo&since=2&seatKey=key-7");
  });

  it("waits longer after each failure, never more than 15 s, and starts again after a good connection", () => {
    const x = setup({ random: () => 1 });
    x.conn.start();
    const waits: number[] = [];
    for (let i = 0; i < 7; i++) {
      x.last().handlers.close(1006);
      waits.push(x.t.waiting[0]!);
      x.t.advance(x.t.waiting[0]!);
    }
    expect(waits).toEqual([500, 1000, 2000, 4000, 8000, 15_000, 15_000]);
    x.last().handlers.open();
    x.welcome(x.last());
    x.last().handlers.close(1006);
    expect(x.t.waiting[0]).toBe(500);
  });

  it("spreads the wait at random, between half and all of the step", () => {
    const low = setup({ random: () => 0 });
    low.conn.start();
    low.last().handlers.close(1006);
    expect(low.t.waiting[0]).toBe(250);
  });

  it("stops trying when the server says the match does not exist", () => {
    const x = setup();
    x.conn.start();
    x.last().handlers.close(4404);
    expect(x.conn.status).toBe("not_found");
    expect(x.t.waiting).toEqual([]);
    expect(x.sockets).toHaveLength(1);
  });

  it("does not show a ball that skips a number: it reconnects and asks for the missing ones", () => {
    const x = setup();
    x.conn.start();
    x.last().handlers.open();
    x.welcome(x.last());
    x.send(x.last(), x.ball(1));
    x.send(x.last(), x.ball(2));
    const first = x.last();
    x.send(first, x.ball(5));
    expect(x.conn.gaps).toBe(1);
    expect(first.closedWith).not.toBeNull();
    expect(x.received.filter((m) => m.type === "ball").map((m) => (m as { seq: number }).seq)).toEqual([1, 2]);
    expect(x.sockets).toHaveLength(2);
    expect(x.last().url).toContain("since=2");
    // late messages from the socket it gave up on are ignored
    x.send(first, x.ball(6));
    expect(x.conn.lastSeq).toBe(2);
  });

  it("measures the server clock with pings and treats a missing answer as a dead connection", () => {
    const x = setup();
    x.conn.start();
    x.last().handlers.open();
    x.welcome(x.last());
    expect(x.last().sent.map((s) => JSON.parse(s).type)).toEqual(["ping"]);
    const ping = JSON.parse(x.last().sent[0]!) as { t: number };
    x.t.advance(100);
    x.send(x.last(), { type: "pong", t: ping.t, serverTime: 5000 });
    expect(x.pongs).toEqual([[5000, ping.t, 100]]);
    x.t.advance(10_000);
    expect(x.last().sent).toHaveLength(2);
    const dead = x.last();
    x.t.advance(8000);
    expect(dead.closedWith).not.toBeNull();
    expect(x.sockets).toHaveLength(2);
  });

  it("ignores messages it cannot read", () => {
    const x = setup();
    x.conn.start();
    x.last().handlers.open();
    x.last().handlers.message("not json");
    x.last().handlers.message(JSON.stringify({ type: "nonsense" }));
    expect(x.received).toEqual([]);
    expect(x.conn.status).toBe("connecting");
  });

  it("nudge reconnects at once when waiting, and does nothing when live", () => {
    const x = setup();
    x.conn.start();
    x.last().handlers.close(1006);
    x.conn.nudge();
    expect(x.sockets).toHaveLength(2);
    expect(x.t.waiting).toHaveLength(0);
    x.last().handlers.open();
    x.welcome(x.last());
    x.conn.nudge();
    expect(x.sockets).toHaveLength(2);
  });

  it("stop closes the socket, cancels every timer and never reconnects", () => {
    const x = setup();
    x.conn.start();
    x.last().handlers.open();
    x.welcome(x.last());
    const s = x.last();
    x.conn.stop();
    expect(s.closedWith).toBe(1000);
    s.handlers.close(1000);
    x.t.advance(60_000);
    expect(x.sockets).toHaveLength(1);
    expect(x.t.waiting).toEqual([]);
  });

  it("tells subscribers when the status changes", () => {
    const x = setup();
    let calls = 0;
    x.conn.subscribe(() => calls++);
    x.conn.start();
    x.last().handlers.open();
    x.welcome(x.last());
    x.last().handlers.close(1006);
    expect(calls).toBe(2);
  });
});
