import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import type { ChatMessage } from "@krikbuzz/shared";
import { redis } from "../lib/redis.js";
import { slidingWindow } from "../lib/slidingwindow.js";
import { ChatFanout } from "./fanout.js";

const redisUp = await new Promise<boolean>((resolve) => {
  if (redis.status === "ready") return resolve(true);
  const t = setTimeout(() => resolve(false), 1500);
  redis.once("ready", () => { clearTimeout(t); resolve(true); });
});
afterAll(() => redis.disconnect());

const msg = (i: number): ChatMessage => ({ id: String(i), userId: "u", name: "Fan", text: `m${i}`, createdAt: "t" });

describe("chat fan-out", () => {
  it("sends 100 messages in one batch of 8 plus a hidden count, keeping order and the newest", async () => {
    const sent: Array<{ type: string; messages: ChatMessage[]; hidden: number }> = [];
    const f = new ChatFanout((j) => sent.push(JSON.parse(j)), 20, 8);
    for (let i = 0; i < 100; i++) f.push(msg(i));
    await new Promise((r) => setTimeout(r, 60));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.messages).toHaveLength(8);
    expect(sent[0]!.hidden).toBe(92);
    const ids = sent[0]!.messages.map((m) => Number(m.id));
    expect([...ids].sort((a, b) => a - b)).toEqual(ids);
    expect(ids.at(-1)).toBe(99);
  });

  it("sends nothing when nobody chatted and everything when it is quiet", async () => {
    const sent: string[] = [];
    const f = new ChatFanout((j) => sent.push(j), 10, 8);
    await new Promise((r) => setTimeout(r, 30));
    expect(sent).toHaveLength(0);
    f.push(msg(1)); f.push(msg(2));
    await new Promise((r) => setTimeout(r, 30));
    expect(JSON.parse(sent[0]!)).toMatchObject({ hidden: 0, messages: [{ id: "1" }, { id: "2" }] });
  });
});

describe.skipIf(!redisUp)("sliding window rate limit in Redis", () => {
  const key = () => `test:rl:${randomUUID()}`;

  it("allows 5 and refuses the 6th with a wait time", async () => {
    const k = key();
    const results = [];
    for (let i = 0; i < 6; i++) results.push(await slidingWindow(k, 5, 10_000));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, true, true, false]);
    expect(results[5]!.retryAfterMs).toBeGreaterThan(0);
    expect(results[5]!.retryAfterMs).toBeLessThanOrEqual(10_000);
  });

  it("20 simultaneous requests (two servers' worth) let exactly 5 through", async () => {
    const k = key();
    const results = await Promise.all(Array.from({ length: 20 }, () => slidingWindow(k, 5, 10_000)));
    expect(results.filter((r) => r.allowed)).toHaveLength(5);
  });

  it("slides: a burst just after a burst is refused, and space frees up gradually", async () => {
    const k = key();
    for (let i = 0; i < 5; i++) await slidingWindow(k, 5, 400);
    await new Promise((r) => setTimeout(r, 250));
    expect((await slidingWindow(k, 5, 400)).allowed).toBe(false);
    await new Promise((r) => setTimeout(r, 200));
    expect((await slidingWindow(k, 5, 400)).allowed).toBe(true);
  });

  it("keeps users separate", async () => {
    const a = key(), b = key();
    for (let i = 0; i < 5; i++) await slidingWindow(a, 5, 10_000);
    expect((await slidingWindow(a, 5, 10_000)).allowed).toBe(false);
    expect((await slidingWindow(b, 5, 10_000)).allowed).toBe(true);
  });
});
