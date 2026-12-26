import { sendNotification } from "web-push";
import type { Sql } from "postgres";
import type { Ball } from "@krikbuzz/shared";

const TTL_S = 60; // a wicket that arrives a minute late is no news
const SEND_TIMEOUT_MS = 5000;
const GONE = [404, 410];

type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } };
export type Vapid = { subject: string; publicKey: string; privateKey: string };
type Send = (subscription: Subscription, payload: string) => Promise<unknown>;

export function vapidFrom(env: NodeJS.ProcessEnv): Vapid | null {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = env;
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject: env.DOMAIN ? `https://${env.DOMAIN}` : "https://localhost" };
}

export const webSend = (vapid: Vapid): Send => (subscription, payload) =>
  sendNotification(subscription, payload, { vapidDetails: vapid, TTL: TTL_S, urgency: "high", topic: "wicket", timeout: SEND_TIMEOUT_MS });

export function wicketMessage(ball: Ball): { title: string; body: string } | null {
  if (!ball.wicket) return null;
  return {
    title: `Wicket! ${ball.wicket.out} is out`,
    body: `${ball.score.runs} for ${ball.score.wickets} after ${ball.overLabel} overs. ${ball.wicket.kind === "runout" ? "Run out" : `Bowled by ${ball.bowler}`}.`,
  };
}

/** Never throws: a push service that is slow or down must not reach the ball loop. */
export async function pushWicket(sql: Sql, ball: Ball, send: Send, log: (msg: string) => void): Promise<void> {
  const message = wicketMessage(ball);
  if (!message) return;
  try {
    const rows = await sql<Array<{ endpoint: string; p256dh: string; auth: string }>>`
      select endpoint, p256dh, auth from push_subscriptions where match_id = ${ball.matchId}`;
    const payload = JSON.stringify(message);
    let failed = 0;
    await Promise.all(rows.map(async (r) => {
      try {
        await send({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, payload);
      } catch (err) {
        failed++;
        if (GONE.includes((err as { statusCode?: number }).statusCode ?? 0)) await sql`delete from push_subscriptions where endpoint = ${r.endpoint}`;
      }
    }));
    if (failed) log(`${ball.matchId}: ${failed} of ${rows.length} wicket notifications failed`);
  } catch (err) {
    log(`${ball.matchId}: wicket notifications skipped (${(err as Error).message})`);
  }
}
