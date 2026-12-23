import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { BUCKETS, type Bucket, bucketOf, pointsFor } from "@krikbuzz/shared";
import { connect, insertPredictionBatch, overStatuses, scoringStatements, topLeaders } from "./index.js";
import { balls, matchRuns, overs, users } from "./schema.js";

const URL = process.env.DATABASE_URL ?? "postgres://krikbuzz:krikbuzz@localhost:5432/krikbuzz";
const { sql, db } = connect(URL, 40);
const up = await sql`select 1`.then(() => true, () => false);
const matchIds: string[] = [];

async function newMatch(overCount = 1, status: "open" | "locked" = "open") {
  const matchId = `t-${randomUUID().slice(0, 8)}`;
  matchIds.push(matchId);
  await db.insert(matchRuns).values({ matchId, runId: 1, status: "live" });
  const rows = await db.insert(overs).values(
    Array.from({ length: overCount }, (_, i) => ({ matchId, runId: 1, innings: 1, over: i + 1, status })),
  ).returning();
  return { matchId, overRows: rows };
}
async function newUsers(n: number): Promise<string[]> {
  const rows = await db.insert(users).values(
    Array.from({ length: n }, (_, i) => ({ email: `${randomUUID()}@db.test`, passwordHash: "x", name: `Fan ${i}` })),
  ).returning({ id: users.id });
  return rows.map((r) => r.id);
}

afterAll(async () => {
  if (up) {
    for (const m of matchIds) {
      await sql`delete from predictions where over_id in (select id from overs where match_id = ${m})`;
      await sql`delete from balls where match_id = ${m}`;
      await sql`delete from overs where match_id = ${m}`;
      await sql`delete from match_runs where match_id = ${m}`;
    }
    await sql`delete from users where email like '%@db.test'`;
  }
  await sql.end();
});

describe.skipIf(!up)("predictions against Postgres", () => {
  it("accepts the open over and refuses a duplicate", async () => {
    const { matchId } = await newMatch();
    const [u] = await newUsers(1);
    const req = { userId: u!, innings: 1, over: 1, bucket: "6-10" as Bucket };
    expect(await insertPredictionBatch(sql, matchId, [req])).toHaveLength(1);
    expect(await insertPredictionBatch(sql, matchId, [req])).toHaveLength(0);
    expect((await overStatuses(sql, matchId, [{ innings: 1, over: 1 }])).get("1:1")).toBe("open");
    expect((await overStatuses(sql, matchId, [{ innings: 1, over: 9 }])).get("1:9")).toBeUndefined();
  });

  it("the same user twice at the same instant saves exactly one", async () => {
    const { matchId } = await newMatch();
    const [u] = await newUsers(1);
    const req = { userId: u!, innings: 1, over: 1, bucket: "0-5" as Bucket };
    const results = await Promise.all([
      insertPredictionBatch(sql, matchId, [req]), insertPredictionBatch(sql, matchId, [req]),
      insertPredictionBatch(sql, matchId, [req, req]),
    ]);
    expect(results.flat()).toHaveLength(1);
  });

  for (const mode of ["one row per statement", "25 rows per statement"] as const) {
    it(`1,000 fans fired across the lock (${mode}): none late, none twice`, async () => {
      const { matchId, overRows } = await newMatch();
      const overId = overRows[0]!.id;
      const fans = await newUsers(1000);
      const perStatement = mode === "one row per statement" ? 1 : 25;
      let next = 0;
      let lockedAt: Date | null = null;
      const writer = async () => {
        while (next < fans.length) {
          const chunk = fans.slice(next, next + perStatement);
          next += perStatement;
          await insertPredictionBatch(sql, matchId, chunk.map((userId) => ({ userId, innings: 1, over: 1, bucket: "6-10" as Bucket })));
        }
      };
      const locker = (async () => {
        await new Promise((r) => setTimeout(r, 60));
        await sql`update overs set status = 'locked' where id = ${overId}`;
        const [t] = await sql<Array<{ t: Date }>>`select clock_timestamp() as t`;
        lockedAt = t!.t;
      })();
      await Promise.all([...Array.from({ length: 20 }, writer), locker]);

      const [late] = await sql<Array<{ n: string }>>`select count(*) as n from predictions where over_id = ${overId} and created_at > ${lockedAt!}`;
      const [total] = await sql<Array<{ n: string; d: string }>>`select count(*) as n, count(distinct user_id) as d from predictions where over_id = ${overId}`;
      expect(Number(late!.n)).toBe(0);
      expect(total!.n).toBe(total!.d);
      expect(Number(total!.n)).toBeGreaterThan(0);
    });
  }

  it("scores all nine guess and result pairs like the shared rule, and twice changes nothing", async () => {
    const { matchId } = await newMatch(3, "locked");
    const sample: Record<Bucket, number> = { "0-5": 3, "6-10": 8, "11+": 14 };
    const overRows = await db.select().from(overs).where((await import("drizzle-orm")).eq(overs.matchId, matchId));
    const byOver = new Map(overRows.map((o) => [o.over, o.id]));
    const [u] = await newUsers(1);
    const expected: number[] = [];
    // one fan guesses each bucket on each of the 3 overs (9 rows need 9 users)
    const fans = await newUsers(3);
    void u;
    for (const [i, actual] of BUCKETS.entries()) {
      await db.insert(balls).values({
        matchId, seq: 1_000_000 + i + Math.floor(Math.random() * 1e6), runId: 1, innings: 1, over: i + 1,
        payload: { runsBat: sample[actual], extras: 0, overEnd: true }, bowledAt: new Date(),
      });
      for (const [j, guess] of BUCKETS.entries()) {
        await sql`insert into predictions (user_id, over_id, bucket) values (${fans[j]!}, ${byOver.get(i + 1)!}, ${guess})`;
        expected.push(pointsFor(guess, bucketOf(sample[actual])));
      }
    }
    for (const s of scoringStatements(matchId, 1)) await db.execute(s);
    const read = async () => (await sql<Array<{ points: number }>>`
      select p.points from predictions p join overs o on o.id = p.over_id where o.match_id = ${matchId} order by o.over, p.bucket`).map((r) => r.points);
    const first = await read();
    expect([...first].sort()).toEqual([...expected].sort());
    for (const s of scoringStatements(matchId, 1)) await db.execute(s);
    expect(await read()).toEqual(first);
    const board = await topLeaders(sql, matchId, "all", 10);
    expect(board.length).toBeGreaterThan(0);
    expect(board[0]!.rank).toBe(1);
  });
});
