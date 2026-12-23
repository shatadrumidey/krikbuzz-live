import type { FastifyInstance } from "fastify";
import { and, desc, eq, sql as dsql } from "drizzle-orm";
import { z } from "zod";
import { type Db, matchRuns } from "@krikbuzz/db";
import { notFound } from "../lib/errors.js";

const MATCH_IDS = ["demo", "lab"];
const INSERT_TRIES = 3;
const simulateBody = z.object({ fresh: z.boolean().optional() }).passthrough();

async function pendingOrLive(db: Db, matchId: string, status: "pending" | "live") {
  const [row] = await db.select().from(matchRuns)
    .where(and(eq(matchRuns.matchId, matchId), eq(matchRuns.status, status)))
    .orderBy(desc(matchRuns.runId)).limit(1);
  return row;
}

/** Ask the worker for a new run. The worker owns every write to balls and overs. */
async function requestRun(db: Db, matchId: string): Promise<number> {
  for (let i = 0; i < INSERT_TRIES; i++) {
    const existing = await pendingOrLive(db, matchId, "pending");
    if (existing) return existing.runId;
    const [max] = await db.select({ m: dsql<number>`coalesce(max(${matchRuns.runId}), 0)` }).from(matchRuns)
      .where(eq(matchRuns.matchId, matchId));
    const runId = Number(max?.m ?? 0) + 1;
    const rows = await db.insert(matchRuns).values({ matchId, runId, status: "pending" })
      .onConflictDoNothing().returning();
    if (rows[0]) return runId;
  }
  throw new Error("could not request a run");
}

export async function simulateRoutes(app: FastifyInstance, opts: { db: Db }) {
  const { db } = opts;

  app.post<{ Params: { id: string } }>("/api/matches/:id/simulate", { config: { admin: true } }, async (req, reply) => {
    if (!MATCH_IDS.includes(req.params.id)) throw notFound("No such match.");
    const body = simulateBody.safeParse(req.body ?? {});
    const fresh = body.success && body.data.fresh === true;

    const live = await pendingOrLive(db, req.params.id, "live");
    const pending = await pendingOrLive(db, req.params.id, "pending");
    if (live && !fresh && !pending) return reply.code(200).send({ runId: live.runId });
    if (pending) return reply.code(202).send({ runId: pending.runId });
    return reply.code(202).send({ runId: await requestRun(db, req.params.id) });
  });
}


