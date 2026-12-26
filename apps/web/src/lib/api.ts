import { z } from "zod";
import {
  ballSchema, bucketSchema, chatMessageSchema, factSchema, leaderSchema, userSchema, type Bucket,
} from "@krikbuzz/shared";

export class ApiError extends Error {
  constructor(public status: number, message: string, public retryAfter = 0) {
    super(message);
  }
}

const errorSchema = z.object({ error: z.object({ message: z.string() }) });

type Options = { body?: unknown; token?: string | null; signal?: AbortSignal };

async function request<T>(path: string, schema: z.ZodType<T>, o: Options = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (o.body !== undefined) headers["content-type"] = "application/json";
  if (o.token) headers.authorization = `Bearer ${o.token}`;
  let res: Response;
  try {
    res = await fetch(path, {
      method: o.body === undefined ? "GET" : "POST", headers, cache: "no-store",
      ...(o.body === undefined ? {} : { body: JSON.stringify(o.body) }), ...(o.signal ? { signal: o.signal } : {}),
    });
  } catch {
    throw new ApiError(0, "Check your connection and try again.");
  }
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = errorSchema.safeParse(json);
    throw new ApiError(res.status, parsed.success ? parsed.data.error.message : "Try again in a moment.", Number(res.headers.get("retry-after")) || 0);
  }
  return schema.parse(json);
}

const session = z.object({ token: z.string(), user: userSchema });
export type Session = z.infer<typeof session>;
export const sessionSchema = session;

const prediction = z.object({ innings: z.union([z.literal(1), z.literal(2)]), over: z.number(), runId: z.number(), bucket: bucketSchema });
const summary = z.object({ type: z.literal("summary"), runId: z.number(), innings: z.number(), highlights: z.array(z.string()), at: z.number() });
const ask = z.object({ answer: z.string(), facts: z.array(factSchema), suggestions: z.array(z.string()).default([]) });
export type AskAnswer = z.infer<typeof ask>;

const match = (id: string) => `/api/matches/${encodeURIComponent(id)}`;

export const api = {
  signup: (body: { email: string; password: string; name: string }) => request("/api/auth/signup", session, { body }),
  login: (body: { email: string; password: string }) => request("/api/auth/login", session, { body }),
  balls: (id: string, since: number) => request(`${match(id)}/balls?since=${since}`, z.object({ balls: z.array(ballSchema) })),
  summaries: (id: string) => request(`${match(id)}/summaries`, z.object({ summaries: z.array(summary) })),
  myPredictions: (id: string, token: string) => request(`${match(id)}/predictions/me`, z.object({ predictions: z.array(prediction) }), { token }),
  // The server refuses any extra field, so only these three are copied.
  predict: (id: string, token: string, { innings, over, bucket }: { innings: 1 | 2; over: number; bucket: Bucket }) =>
    request(`${match(id)}/predictions`, z.object({ prediction }), { token, body: { innings, over, bucket } }),
  leaderboard: (id: string, scope: "run" | "all", token: string | null) =>
    request(`${match(id)}/leaderboard?scope=${scope}`, z.object({ leaders: z.array(leaderSchema), me: leaderSchema.nullable() }), { token }),
  pushKey: () => request("/api/push/key", z.object({ key: z.string().nullable() })),
  pushOn: (id: string, token: string, { endpoint, keys }: PushSubscriptionJSON) =>
    request(`${match(id)}/push`, z.object({ subscribed: z.boolean() }), { token, body: { endpoint, keys: { p256dh: keys?.p256dh, auth: keys?.auth } } }),
  pushOff: (id: string, token: string, endpoint: string) =>
    request(`${match(id)}/push/remove`, z.object({ subscribed: z.boolean() }), { token, body: { endpoint } }),
  chat: (id: string) => request(`${match(id)}/chat`, z.object({ messages: z.array(chatMessageSchema) })),
  say: (id: string, token: string, text: string) => request(`${match(id)}/chat`, z.object({ message: chatMessageSchema }), { token, body: { text } }),
  ask: (id: string, token: string, question: string) => request(`${match(id)}/ask`, ask, { token, body: { question } }),
};
