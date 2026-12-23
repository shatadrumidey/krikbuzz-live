import type { FastifyInstance } from "fastify";
import type { Sql } from "postgres";
import { type Scope, rankOf, topLeaders } from "@krikbuzz/db";
import { predictionBody } from "@krikbuzz/shared";
import { HttpError, bad, notFound } from "../lib/errors.js";
import { PredictionBatcher } from "../predictions/batcher.js";

const LEADERBOARD_LIMIT = 50;
const LEADERBOARD_CACHE_MS = 1000;
const MESSAGES: Record<string, string> = {
  duplicate: "You already predicted that over.",
  locked: "That over has already started. Predict the next one.",
  not_open: "That over is not open for predictions yet.",
};

export async function predictionRoutes(app: FastifyInstance, opts: { sql: Sql; matchIds: string[] }) {
  const { sql, matchIds } = opts;
  const batcher = new PredictionBatcher(sql);
  const known = (id: string) => { if (!matchIds.includes(id)) throw notFound("No such match."); };

  app.post<{ Params: { id: string } }>("/api/matches/:id/predictions", async (req, reply) => {
    known(req.params.id);
    const body = predictionBody.safeParse(req.body);
    if (!body.success) throw bad("Send innings (1 or 2), over (a number) and bucket (0-5, 6-10 or 11+).");
    const outcome = await batcher.submit(req.params.id, { userId: req.user!.id, ...body.data });
    if (!outcome.ok) throw new HttpError(409, outcome.reason, MESSAGES[outcome.reason]!);
    const p = outcome.prediction;
    return reply.code(201).send({
      prediction: { id: p.id, innings: p.innings, over: p.over, runId: p.runId, bucket: p.bucket, points: null },
    });
  });

  app.get<{ Params: { id: string } }>("/api/matches/:id/predictions/me", async (req) => {
    known(req.params.id);
    const rows = await sql<Array<{ id: string; innings: number; over: number; run_id: number; bucket: string; points: number | null; status: string }>>`
      select p.id, o.innings, o.over, o.run_id, p.bucket, p.points, o.status
      from predictions p join overs o on o.id = p.over_id
      where o.match_id = ${req.params.id} and p.user_id = ${req.user!.id}
      order by p.id desc limit 100`;
    return {
      predictions: rows.map((r) => ({
        id: Number(r.id), innings: r.innings, over: r.over, runId: r.run_id, bucket: r.bucket, points: r.points, overStatus: r.status,
      })),
    };
  });

  const cache = new Map<string, { at: number; value: Awaited<ReturnType<typeof topLeaders>> }>();
  app.get<{ Params: { id: string }; Querystring: { scope?: string } }>(
    "/api/matches/:id/leaderboard", { config: { public: true } }, async (req) => {
      known(req.params.id);
      const scope = (req.query.scope ?? "all") as Scope;
      if (scope !== "all" && scope !== "run") throw bad("scope must be all or run.");
      const key = `${req.params.id}|${scope}`;
      let hit = cache.get(key);
      if (!hit || Date.now() - hit.at > LEADERBOARD_CACHE_MS) {
        hit = { at: Date.now(), value: await topLeaders(sql, req.params.id, scope, LEADERBOARD_LIMIT) };
        cache.set(key, hit);
      }
      const me = req.user ? await rankOf(sql, req.params.id, scope, req.user.id) : null;
      return { leaders: hit.value, me };
    });
}
