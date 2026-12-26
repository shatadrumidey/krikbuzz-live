import type { FastifyInstance } from "fastify";
import type { Sql } from "postgres";
import { pushRemoveBody, pushSubscribeBody } from "@krikbuzz/shared";
import { bad, notFound } from "../lib/errors.js";

const DEVICES_PER_USER = 5;

export async function pushRoutes(app: FastifyInstance, opts: { sql: Sql; matchIds: string[]; publicKey: string | null }) {
  const { sql, publicKey } = opts;
  const known = (id: string) => { if (!opts.matchIds.includes(id)) throw notFound("No such match."); };

  app.get("/api/push/key", { config: { public: true } }, async () => ({ key: publicKey }));

  app.post<{ Params: { id: string } }>("/api/matches/:id/push", async (req, reply) => {
    known(req.params.id);
    const body = pushSubscribeBody.safeParse(req.body);
    if (!body.success) throw bad("That browser's notification address was not accepted.");
    const { endpoint, keys } = body.data;
    const userId = req.user!.id;
    await sql`insert into push_subscriptions (endpoint, user_id, match_id, p256dh, auth)
      values (${endpoint}, ${userId}, ${req.params.id}, ${keys.p256dh}, ${keys.auth})
      on conflict (endpoint) do update set user_id = excluded.user_id, match_id = excluded.match_id,
        p256dh = excluded.p256dh, auth = excluded.auth, created_at = now()`;
    await sql`delete from push_subscriptions where user_id = ${userId} and endpoint not in (
      select endpoint from push_subscriptions where user_id = ${userId} order by created_at desc limit ${DEVICES_PER_USER})`;
    return reply.code(201).send({ subscribed: true });
  });

  app.post<{ Params: { id: string } }>("/api/matches/:id/push/remove", async (req) => {
    known(req.params.id);
    const body = pushRemoveBody.safeParse(req.body);
    if (!body.success) throw bad("endpoint is required.");
    await sql`delete from push_subscriptions where endpoint = ${body.data.endpoint} and user_id = ${req.user!.id}`;
    return { subscribed: false };
  });
}
