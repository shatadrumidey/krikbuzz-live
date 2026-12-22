import { describe, expect, it } from "vitest";
import { connect, getBalls, latestSeq, sleep } from "./helpers.js";

describe("replay", () => {
  it("20 sockets that drop and return lose, repeat and reorder nothing", async () => {
    const start = await latestSeq();
    const fans = Array.from({ length: 20 }, () => ({ got: [] as number[], last: start }));

    async function session(f: (typeof fans)[number], ms: number) {
      const c = connect("demo", f.last);
      await c.open;
      await sleep(ms);
      c.close();
      for (const { ball } of c.balls) {
        f.got.push(ball.seq);
        f.last = Math.max(f.last, ball.seq);
      }
    }

    await Promise.all(
      fans.map(async (f) => {
        for (let i = 0; i < 4; i++) {
          await session(f, 2000 + Math.random() * 6000);
          await sleep(1000 + Math.random() * 6000);
        }
        await session(f, 5000);
      }),
    );

    const end = Math.min(...fans.map((f) => f.last));
    const truth = (await getBalls(start)).filter((b) => b.seq <= end).map((b) => b.seq);
    for (const f of fans) {
      const mine = f.got.filter((s) => s <= end);
      expect(mine).toEqual(truth);
    }
  });

  it("a client behind by a whole minute gets every missed ball before live ones", async () => {
    const behind = Math.max(0, (await latestSeq()) - 30);
    const c = connect("demo", behind);
    await c.open;
    await sleep(6000);
    const seqs = c.balls.map((x) => x.ball.seq);
    c.close();
    expect(seqs[0]).toBe(behind + 1);
    for (let i = 1; i < seqs.length; i++) expect(seqs[i]).toBe(seqs[i - 1]! + 1);
  });
});
