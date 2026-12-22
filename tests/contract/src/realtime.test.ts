import { describe, expect, it } from "vitest";
import { connect, getBalls, latestSeq, percentile, sleep, syncClock } from "./helpers.js";

const FANS = Number(process.env.REALTIME_FANS ?? 50);
const SECONDS = Number(process.env.REALTIME_SECONDS ?? 60);
const LIMIT_MS = 1000;

describe("realtime", () => {
  it(`${FANS} sockets for ${SECONDS}s all get every ball, in order, within 1 s`, async () => {
    const start = await latestSeq();
    const clients = Array.from({ length: FANS }, () => connect("demo", start));
    await Promise.all(clients.map((c) => c.open));
    await Promise.all(clients.map((c) => syncClock(c)));
    await sleep(SECONDS * 1000);
    const delays: number[] = [];
    const end = await latestSeq();
    const truth = (await getBalls(start)).filter((b) => b.seq <= end);
    for (const c of clients) {
      const got = c.balls.filter((x) => x.ball.seq <= end);
      expect(got.map((x) => x.ball.seq)).toEqual(truth.map((b) => b.seq));
      for (const { ball, recvAt } of got) delays.push(recvAt + c.offset - Date.parse(ball.bowledAt));
      expect(c.messages.find((m) => m.type === "welcome")).toBeTruthy();
    }
    clients.forEach((c) => c.close());
    delays.sort((a, b) => a - b);
    const p50 = percentile(delays, 50), p99 = percentile(delays, 99), max = delays[delays.length - 1]!;
    console.log(`realtime: balls=${truth.length} p50=${p50.toFixed(0)}ms p99=${p99.toFixed(0)}ms max=${max.toFixed(0)}ms`);
    expect(p99).toBeLessThan(LIMIT_MS);
  });

  it("sends welcome first, then balls, and answers ping", async () => {
    const c = connect("demo", Math.max(0, (await latestSeq()) - 5));
    await c.open;
    await c.waitFor((m) => m.type === "ball", 5000);
    expect(c.messages[0]!.type).toBe("welcome");
    const t = Date.now();
    c.send({ type: "ping", t });
    const pong = await c.waitFor((m) => m.type === "pong", 3000);
    expect(pong.t).toBe(t);
    expect(typeof pong.serverTime).toBe("number");
    c.close();
  });
});
