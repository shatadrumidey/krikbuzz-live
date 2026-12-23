import type { FastifyInstance } from "fastify";
import type { Sql } from "postgres";
import { chatBody, type ChatMessage } from "@krikbuzz/shared";
import { configuredProviders } from "@krikbuzz/ai";
import { Moderator } from "../chat/moderation.js";
import { HttpError, bad, notFound } from "../lib/errors.js";
import { pgQuota } from "../lib/aiquota.js";
import { redis } from "../lib/redis.js";
import { slidingWindow } from "../lib/slidingwindow.js";
import type { Live } from "../realtime/live.js";

const MESSAGES_PER_WINDOW = 5;
const WINDOW_MS = 10_000;
const HISTORY = 50;
const REASONS = {
  abuse: "That message was not sent because it contains abusive language.",
  link: "That message was not sent because links are not allowed in chat.",
  ai: "That message was not sent because it breaks the chat rules.",
} as const;

export async function chatRoutes(app: FastifyInstance, opts: { sql: Sql; live: Live; moderator?: Moderator }) {
  const { sql, live } = opts;
  const moderator = opts.moderator ?? new Moderator(configuredProviders(process.env), pgQuota(sql));
  const known = (id: string) => { if (!live.feeds.has(id)) throw notFound("No such match."); };

  app.get<{ Params: { id: string } }>("/api/matches/:id/chat", { config: { public: true } }, async (req) => {
    known(req.params.id);
    const rows = await sql<Array<{ id: string; user_id: string; name: string; text: string; created_at: Date | string }>>`
      select m.id, m.user_id, u.name, m.text, m.created_at from chat_messages m join users u on u.id = m.user_id
      where m.match_id = ${req.params.id} and m.status = 'ok' order by m.id desc limit ${HISTORY}`;
    const messages: ChatMessage[] = rows.reverse().map((r) => ({
      id: String(r.id), userId: r.user_id, name: r.name, text: r.text, createdAt: new Date(r.created_at).toISOString(),
    }));
    return { messages };
  });

  app.post<{ Params: { id: string } }>("/api/matches/:id/chat", async (req, reply) => {
    known(req.params.id);
    const body = chatBody.safeParse(req.body);
    if (!body.success) throw bad("A chat message must be between 1 and 280 characters.");
    const user = req.user!;

    const limit = await slidingWindow(`rl:chat:${user.id}`, MESSAGES_PER_WINDOW, WINDOW_MS);
    if (!limit.allowed) {
      const wait = Math.max(1, Math.ceil(limit.retryAfterMs / 1000));
      throw new HttpError(429, "rate_limited", `You are sending messages too fast. Try again in ${wait} s.`, { "retry-after": String(wait) });
    }

    const verdict = await moderator.check(body.data.text);
    if (!verdict.allow) {
      await sql`insert into chat_messages (match_id, user_id, text, status) values (${req.params.id}, ${user.id}, ${body.data.text}, 'blocked')`;
      throw new HttpError(422, "blocked", REASONS[verdict.reason]);
    }

    const [row] = await sql<Array<{ id: string; created_at: Date | string }>>`
      insert into chat_messages (match_id, user_id, text, status) values (${req.params.id}, ${user.id}, ${body.data.text}, 'ok')
      returning id, created_at`;
    const message: ChatMessage = { id: String(row!.id), userId: user.id, name: user.name, text: body.data.text, createdAt: new Date(row!.created_at).toISOString() };
    try {
      await redis.publish(`chat:${req.params.id}`, JSON.stringify(message));
    } catch {
      live.chat.get(req.params.id)?.push(message); // Redis is down: this server still delivers to its own fans
    }
    return reply.code(201).send({ message });
  });
}
