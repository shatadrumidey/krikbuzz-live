import { describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { type BallStore, type Entry, MatchFeed, toEntry } from "./feed.js";
import { type Client, Room } from "./hub.js";

const BALLS = 1000;
const DROP = 0.05;
const POLL_EVERY = 4;

const ball = (seq: number): Entry => toEntry(JSON.stringify({ type: "ball", seq, runId: 1 }), seq, 1);
function mulberry(seed: number) {
  let a = seed;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function storeOf(all: Entry[]): BallStore {
  return {
    after: async (_m, since) => all.filter((e) => e.seq > since),
    latest: async (_m, n) => all.slice(-n),
    maxSeq: async () => all[all.length - 1]?.seq ?? 0,
    runStarts: async () => [{ runId: 1, firstSeq: 1 }],
  };
}

function client(since: number) {
  const got: number[] = [];
  const ws = { readyState: WebSocket.OPEN, bufferedAmount: 0, send: (b: Buffer) => got.push(JSON.parse(b.toString()).seq) };
  const c: Client = { ws: ws as unknown as WebSocket, seat: 0, state: "catching_up", queue: [], lastSent: since, alive: true };
  return { c, got, since };
}

describe("Redis drops 5% of messages", () => {
  it("two servers still give every fan every ball, once, in order", async () => {
    const all: Entry[] = [];
    const store = storeOf(all);
    const servers = await Promise.all([1, 2].map(async () => {
      const feed = new MatchFeed("demo", store, () => {}, 1000);
      await feed.load();
      return { feed, room: new Room(feed), fans: [] as ReturnType<typeof client>[] };
    }));
    const rng = mulberry(7);
    const dropped = [0, 0];

    for (let seq = 1; seq <= BALLS; seq++) {
      const e = ball(seq);
      all.push(e); // saved first
      for (const [i, s] of servers.entries()) {
        if (rng() < DROP) dropped[i]!++;       // Redis lost it for this server
        else {
          await s.feed.ingest(e);
          // the next message that does arrive repairs the gap at once, without waiting for the periodic check
          expect(s.feed.latestSeq).toBe(seq);
        }
        if (seq % POLL_EVERY === 0) await s.feed.poll();
        if (rng() < 0.05) {                    // a fan joins now, asking for some earlier point
          const fan = client(Math.max(0, seq - Math.floor(rng() * 60)));
          s.fans.push(fan);
          void s.room.attach(fan.c, fan.since);
        }
      }
    }
    for (const s of servers) await s.feed.poll();   // the 5 s check catches a dropped last ball
    await new Promise((r) => setTimeout(r, 20));

    expect(dropped[0]! + dropped[1]!).toBeGreaterThan(60);
    for (const s of servers) {
      expect(s.feed.latestSeq).toBe(BALLS);
      expect(s.fans.length).toBeGreaterThan(30);
      for (const fan of s.fans) {
        const expected = Array.from({ length: BALLS - fan.since }, (_, i) => fan.since + 1 + i);
        expect(fan.got).toEqual(expected);
      }
    }
  });

  it("the very last ball being dropped is found by the periodic check", async () => {
    const all = [ball(1), ball(2), ball(3)];
    const feed = new MatchFeed("demo", storeOf(all), () => {}, 1000);
    await feed.load();
    const room = new Room(feed);
    const fan = client(3);
    await room.attach(fan.c, 3);
    all.push(ball(4)); // saved, but Redis never delivers it
    expect(feed.latestSeq).toBe(3);
    await feed.poll();
    expect(feed.latestSeq).toBe(4);
    expect(fan.got).toEqual([4]);
  });
});
