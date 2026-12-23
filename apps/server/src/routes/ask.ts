import type { FastifyInstance } from "fastify";
import type { Sql } from "postgres";
import { configuredProviders } from "@krikbuzz/ai";
import { DEFAULT_TEAMS } from "@krikbuzz/engine";
import { askBody } from "@krikbuzz/shared";
import { type AskResponse, answerQuestion } from "../ask/router.js";
import { HttpError, bad, notFound } from "../lib/errors.js";
import { pgQuota } from "../lib/aiquota.js";
import { slidingWindow } from "../lib/slidingwindow.js";
import type { Live } from "../realtime/live.js";

const QUESTIONS_PER_WINDOW = 6;
const WINDOW_MS = 60_000;

export async function askRoutes(app: FastifyInstance, opts: { sql: Sql; live: Live }) {
  const { sql, live } = opts;
  const providers = configuredProviders(process.env);
  const quota = pgQuota(sql);
  const cache = new Map<string, AskResponse>();

  app.post<{ Params: { id: string } }>("/api/matches/:id/ask", async (req) => {
    const feed = live.feeds.get(req.params.id);
    if (!feed) throw notFound("No such match.");
    const body = askBody.safeParse(req.body);
    if (!body.success) throw bad("A question must be between 1 and 300 characters.");

    const limit = await slidingWindow(`rl:ask:${req.user!.id}`, QUESTIONS_PER_WINDOW, WINDOW_MS);
    if (!limit.allowed) {
      const wait = Math.max(1, Math.ceil(limit.retryAfterMs / 1000));
      throw new HttpError(429, "rate_limited", `You are asking too fast. Try again in ${wait} s.`, { "retry-after": String(wait) });
    }

    const ctx = { balls: feed.currentRunBalls(), teams: DEFAULT_TEAMS };
    const { answer, facts, suggestions } = await answerQuestion(ctx, body.data.question, { teams: DEFAULT_TEAMS, providers, quota, cache });
    return { answer, facts, suggestions };
  });
}
