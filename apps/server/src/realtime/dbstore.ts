import { and, asc, desc, eq, gt, sql as dsql } from "drizzle-orm";
import { type Db, balls } from "@krikbuzz/db";
import { type BallStore, type Entry, rowToJson, toEntry } from "./feed.js";

type Row = { matchId: string; seq: number; runId: number; payload: unknown; bowledAt: Date };
const entry = (r: Row): Entry => toEntry(rowToJson(r.matchId, r.seq, r.runId, r.payload, r.bowledAt), r.seq, r.runId);

export function dbStore(db: Db): BallStore {
  return {
    async after(matchId, since, limit = 5000) {
      const rows = await db.select().from(balls)
        .where(and(eq(balls.matchId, matchId), gt(balls.seq, since))).orderBy(asc(balls.seq)).limit(limit);
      return rows.map(entry);
    },
    async latest(matchId, count) {
      const rows = await db.select().from(balls).where(eq(balls.matchId, matchId)).orderBy(desc(balls.seq)).limit(count);
      return rows.reverse().map(entry);
    },
    async maxSeq(matchId) {
      const [r] = await db.select({ m: dsql<number>`coalesce(max(${balls.seq}), 0)` }).from(balls).where(eq(balls.matchId, matchId));
      return Number(r?.m ?? 0);
    },
    async runStarts(matchId) {
      const rows = await db.select({ runId: balls.runId, firstSeq: dsql<number>`min(${balls.seq})` }).from(balls)
        .where(eq(balls.matchId, matchId)).groupBy(balls.runId).orderBy(desc(balls.runId)).limit(4);
      return rows.map((r) => ({ runId: r.runId, firstSeq: Number(r.firstSeq) }));
    },
  };
}
