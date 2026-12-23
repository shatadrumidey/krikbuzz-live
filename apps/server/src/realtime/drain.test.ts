import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { type BallStore, MatchFeed } from "./feed.js";
import { Hub } from "./hub.js";

const store: BallStore = { after: async () => [], latest: async () => [], maxSeq: async () => 0, runStarts: async () => [] };
const closers: Array<() => void> = [];
afterEach(() => { for (const c of closers.splice(0)) c(); });

async function start() {
  const feed = new MatchFeed("demo", store);
  await feed.load();
  const hub = new Hub([feed], 0);
  const server = createServer();
  hub.listen(server);
  await new Promise<void>((r) => server.listen(0, r));
  closers.push(() => server.close());
  return { hub, port: (server.address() as AddressInfo).port };
}
const open = (port: number) => new Promise<WebSocket>((res, rej) => {
  const ws = new WebSocket(`ws://localhost:${port}/ws?matchId=demo`);
  ws.once("message", () => res(ws));
  ws.once("error", rej);
});

describe("shutdown", () => {
  it("closes every fan with code 1012 and refuses new ones while draining", async () => {
    const { hub, port } = await start();
    const fans = await Promise.all([open(port), open(port), open(port)]);
    const codes = fans.map((ws) => new Promise<number>((r) => ws.once("close", (code) => r(code))));
    const t = Date.now();
    await hub.drain();
    expect(await Promise.all(codes)).toEqual([1012, 1012, 1012]);
    expect(Date.now() - t).toBeLessThan(1000);
    const late = new WebSocket(`ws://localhost:${port}/ws?matchId=demo`);
    const code = await new Promise<number>((r) => late.once("close", (c) => r(c)));
    expect(code).toBe(1012);
  });
});
