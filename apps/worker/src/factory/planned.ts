import { randomBytes, randomInt } from "node:crypto";
import { and, asc, eq, inArray, sql as dsql } from "drizzle-orm";
import { DEFAULT_TEAMS, type Delivery, type EngineBall, playMatch } from "@krikbuzz/engine";
import { type Db, plannedBalls, plannedMatches } from "@krikbuzz/db";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Plays matches in private and keeps them where no public route can read. The seed is never printed. */
export async function createPlannedMatches(db: Db, count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const seed = randomInt(1, 2_000_000_000);
    const id = `pm_${randomBytes(6).toString("hex")}`;
    const balls = playMatch(DEFAULT_TEAMS, seed);
    await db.transaction(async (tx) => {
      await tx.insert(plannedMatches).values({ id, seed: String(seed) });
      const rows = balls.map((payload, k) => ({ matchId: id, n: k + 1, payload }));
      for (let at = 0; at < rows.length; at += 200) await tx.insert(plannedBalls).values(rows.slice(at, at + 200));
    });
    ids.push(id);
  }
  return ids;
}

export type PlannedBall = { payload: EngineBall; line: string };
export type PlannedRun = { id: string; seed: number; isRepeat: boolean; balls: PlannedBall[] };

export async function loadPlannedBalls(db: Db | Tx, id: string): Promise<PlannedBall[]> {
  const rows = await db.select({ payload: plannedBalls.payload, line: plannedBalls.line }).from(plannedBalls)
    .where(eq(plannedBalls.matchId, id)).orderBy(asc(plannedBalls.n));
  return rows.map((r) => ({ payload: r.payload as EngineBall, line: r.line ?? "" }));
}

/**
 * The next unused planned match, at random. When all are used, they all become unused again and the
 * one chosen is a repeat (its used_at is already set). Null when none exist.
 */
export async function takePlanned(tx: Tx, only?: string[]): Promise<PlannedRun | null> {
  const mine = only ? inArray(plannedMatches.id, only) : undefined;
  const pick = () => tx.select().from(plannedMatches).where(and(eq(plannedMatches.status, "unused"), mine))
    .orderBy(dsql`exists (select 1 from radio_clips c where c.match_id = ${plannedMatches.id} and c.file <> '') desc, random()`).limit(1).for("update", { skipLocked: true });
  let [row] = await pick();
  if (!row) {
    const [any] = await tx.select({ id: plannedMatches.id }).from(plannedMatches).where(mine).limit(1);
    if (!any) return null;
    await tx.update(plannedMatches).set({ status: "unused" }).where(mine);
    [row] = await pick();
    if (!row) return null;
  }
  await tx.update(plannedMatches).set({ status: "used", usedAt: new Date() }).where(eq(plannedMatches.id, row.id));
  return { id: row.id, seed: Number(row.seed), isRepeat: row.usedAt !== null, balls: await loadPlannedBalls(tx, row.id) };
}

/**
 * With nobody watching, the match used longest ago is played again: the radio stays on and no fresh
 * match is spent. Only matches with a recorded clip. Null when none has been used yet.
 */
export async function takeRepeat(tx: Tx, only?: string[]): Promise<PlannedRun | null> {
  const mine = only ? inArray(plannedMatches.id, only) : undefined;
  const [row] = await tx.select().from(plannedMatches).where(and(
    mine, dsql`${plannedMatches.usedAt} is not null`,
    dsql`exists (select 1 from radio_clips c where c.match_id = ${plannedMatches.id} and c.file <> '')`,
  )).orderBy(asc(plannedMatches.usedAt)).limit(1).for("update", { skipLocked: true });
  if (!row) return null;
  await tx.update(plannedMatches).set({ usedAt: new Date() }).where(eq(plannedMatches.id, row.id));
  return { id: row.id, seed: Number(row.seed), isRepeat: true, balls: await loadPlannedBalls(tx, row.id) };
}

export const toDelivery = (b: EngineBall): Delivery => ({
  bowler: b.bowler, runsBat: b.runsBat, extras: b.extras, extraType: b.extraType, wicket: b.wicket,
  shot: b.shot, zone: b.zone, speedKph: b.speedKph,
});
