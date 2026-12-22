import { describe, expect, it } from "vitest";
import { api, getBalls, latestSeq, sleep } from "./helpers.js";

describe("balls", () => {
  it("lists the demo match", async () => {
    const r = await api("/api/matches");
    expect(r.status).toBe(200);
    expect(r.json.matches.map((m: { id: string }) => m.id)).toContain("demo");
  });

  it("returns 404 for an unknown match", async () => {
    expect((await api("/api/matches/nope/balls?since=0")).status).toBe(404);
  });

  it("since=N returns only seq > N, in order, with no gaps", async () => {
    const all = await getBalls(0);
    expect(all.length).toBeGreaterThan(10);
    const n = all[Math.floor(all.length / 2)]!.seq;
    const tail = await getBalls(n);
    expect(tail.every((b) => b.seq > n)).toBe(true);
    for (let i = 1; i < tail.length; i++) expect(tail[i]!.seq).toBe(tail[i - 1]!.seq + 1);
    expect(tail[0]!.seq).toBe(n + 1);
    expect(tail.every((b) => b.type === "ball" && Number.isInteger(b.seq))).toBe(true);
  });

  it("a new ball arrives at least every 3 s over 30 s", async () => {
    const start = await latestSeq();
    await sleep(30_000);
    const fresh = await getBalls(start);
    expect(fresh.length).toBeGreaterThanOrEqual(10);
    const times = fresh.map((b) => Date.parse(b.bowledAt));
    for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBeLessThanOrEqual(3000);
  });
});
