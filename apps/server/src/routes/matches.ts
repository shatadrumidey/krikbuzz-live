import type { FastifyInstance } from "fastify";
import { sinceQuery } from "@krikbuzz/shared";
import { bad, notFound } from "../lib/errors.js";
import type { Live } from "../realtime/live.js";

export async function matchRoutes(app: FastifyInstance, opts: { live: Live }) {
  const { feeds } = opts.live;

  app.get("/api/matches", { config: { public: true } }, async () => ({
    matches: [...feeds.values()].map((f) => ({
      id: f.matchId, name: f.matchId === "demo" ? "Patna Pythons v Mumbai Monsoons" : "Load test lab",
      live: f.latestSeq > 0, latestSeq: f.latestSeq, runId: f.latestRunId,
    })),
  }));

  app.get<{ Params: { id: string }; Querystring: { since?: string } }>(
    "/api/matches/:id/balls", { config: { public: true } }, async (req, reply) => {
      const feed = feeds.get(req.params.id);
      if (!feed) throw notFound("No such match.");
      const q = sinceQuery.safeParse(req.query);
      if (!q.success) throw bad("since must be a whole number, 0 or more.");
      const since = q.data.since === 0 ? feed.newFanSince() : q.data.since;
      const entries = await feed.range(since);
      return reply.type("application/json").send(`{"balls":[${entries.map((e) => e.json).join(",")}]}`);
    });
}
