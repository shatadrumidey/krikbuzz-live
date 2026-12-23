import { describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { type BallStore, type Entry, MatchFeed, toEntry } from "./feed.js";
import { type Client, Room } from "./hub.js";
import { SeatBook, makeSeatKey, readSeatKey } from "./seats.js";

const ball = (seq: number): Entry => toEntry(JSON.stringify({ type: "ball", seq, runId: 1 }), seq, 1);

function memoryStore(all: Entry[]): BallStore {
  return {
    after: async (_m, since) => all.filter((e) => e.seq > since),
    latest: async (_m, n) => all.slice(-n),
    maxSeq: async () => all[all.length - 1]?.seq ?? 0,
    runStarts: async () => [{ runId: 1, firstSeq: 1 }],
  };
}

function fakeClient(since: number) {
  const sent: number[] = [];
  const ws = {
    readyState: WebSocket.OPEN, bufferedAmount: 0,
    send: (b: Buffer) => sent.push(JSON.parse(b.toString()).seq),
  };
  const c: Client = { ws: ws as unknown as WebSocket, seat: 0, state: "catching_up", queue: [], lastSent: since, alive: true };
  return { c, sent };
}

async function setup(count = 20) {
  const all = Array.from({ length: count }, (_, i) => ball(i + 1));
  const store = memoryStore([...all]);
  const feed = new MatchFeed("demo", store, () => {}, 1000);
  await feed.load();
  const bowl = async () => {
    const e = ball(feed.latestSeq + 1);
    all.push(e);
    await feed.ingest(e);
  };
  return { feed, room: new Room(feed), bowl };
}

describe("join, then read, then drain the queue", () => {
  it("loses and repeats nothing when a ball is bowled right after joining", async () => {
    const { room, bowl, feed } = await setup(20);
    const { c, sent } = fakeClient(10);
    await room.attach(c, 10, { afterJoin: bowl });
    await bowl();
    expect(sent).toEqual(Array.from({ length: feed.latestSeq - 10 }, (_, i) => 11 + i));
  });

  it("the wrong order (read, then join) loses the ball bowled in between", async () => {
    const { room, bowl, feed } = await setup(20);
    const { c, sent } = fakeClient(10);
    await room.attachWrongOrderForTest(c, 10, bowl);
    await bowl();
    const expected = Array.from({ length: feed.latestSeq - 10 }, (_, i) => 11 + i);
    expect(sent).not.toEqual(expected);
    expect(expected.filter((s) => !sent.includes(s))).toEqual([21]);
  });

  it("a live client gets each new ball once, in order", async () => {
    const { room, bowl } = await setup(5);
    const { c, sent } = fakeClient(5);
    await room.attach(c, 5);
    for (let i = 0; i < 5; i++) await bowl();
    expect(sent).toEqual([6, 7, 8, 9, 10]);
  });

  it("stops sending to a client that closed during replay", async () => {
    const { room } = await setup(10);
    const { c, sent } = fakeClient(0);
    (c.ws as unknown as { readyState: number }).readyState = WebSocket.CLOSED;
    await room.attach(c, 0);
    expect(sent).toEqual([]);
    expect(room.clients.has(c)).toBe(false);
  });
});

describe("commentary", () => {
  it("a joining fan gets the lines for the last two balls after the missed balls, once", async () => {
    const { room, feed } = await setup(10);
    for (const seq of [7, 8, 9, 10]) feed.noteCommentary(seq, JSON.stringify({ type: "commentary", ballSeq: seq, text: `line ${seq}` }));
    const got: string[] = [];
    const ws = { readyState: WebSocket.OPEN, bufferedAmount: 0, send: (b: Buffer) => { const m = JSON.parse(b.toString()); got.push(m.type === "ball" ? `ball ${m.seq}` : `line ${m.ballSeq}`); } };
    const c: Client = { ws: ws as unknown as WebSocket, seat: 0, state: "catching_up", queue: [], lastSent: 8, alive: true };
    await room.attach(c, 8);
    expect(got).toEqual(["ball 9", "ball 10", "line 9", "line 10"]);
  });
});

describe("feed", () => {
  it("fills a gap from the store before the next ball, keeping order", async () => {
    const all = Array.from({ length: 10 }, (_, i) => ball(i + 1));
    const feed = new MatchFeed("demo", memoryStore(all), () => {});
    await feed.load();
    const seen: number[] = [];
    feed.subscribe((e) => seen.push(e.seq));
    all.push(ball(11), ball(12), ball(13));
    await feed.ingest(all[12]!); // 11 and 12 were dropped by Redis
    expect(seen).toEqual([11, 12, 13]);
    await feed.ingest(all[12]!); // duplicate
    expect(seen).toEqual([11, 12, 13]);
  });

  it("poll finds a dropped last ball", async () => {
    const all = Array.from({ length: 3 }, (_, i) => ball(i + 1));
    const feed = new MatchFeed("demo", memoryStore(all), () => {});
    await feed.load();
    all.push(ball(4));
    await feed.poll();
    expect(feed.latestSeq).toBe(4);
  });

  it("serves a far-behind client from the store when memory is too short", async () => {
    const all = Array.from({ length: 50 }, (_, i) => ball(i + 1));
    const feed = new MatchFeed("demo", memoryStore(all), () => {}, 10);
    await feed.load();
    const got = await feed.range(5);
    expect(got.map((e) => e.seq)).toEqual(Array.from({ length: 45 }, (_, i) => 6 + i));
  });

  it("since larger than latest returns nothing", async () => {
    const { feed } = await setup(5);
    expect(await feed.range(99)).toEqual([]);
  });
});

describe("seats", () => {
  it("gives the lowest free seat and reuses a freed one", () => {
    const book = new SeatBook(10_000);
    expect([book.take(null), book.take(null), book.take(null)]).toEqual([10_000, 10_001, 10_002]);
    book.release(10_001);
    expect(book.take(null)).toBe(10_001);
  });
  it("keeps a seat from the other server and rejects a forged key", () => {
    const book = new SeatBook(10_000);
    expect(book.take(readSeatKey(makeSeatKey(42)))).toBe(42);
    expect(readSeatKey("42.forged")).toBeNull();
    expect(readSeatKey(null)).toBeNull();
  });
});
