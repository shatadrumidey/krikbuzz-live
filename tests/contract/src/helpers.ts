import WebSocket from "ws";
import type { Ball } from "@krikbuzz/shared";
import { ADMIN_EMAIL, ADMIN_PASSWORD, TARGET_URL, WS_URL } from "./env.js";

export type ApiResult<T = any> = { status: number; json: T; headers: Headers };

export async function api<T = any>(
  path: string,
  opts: { method?: string; token?: string; body?: unknown } = {},
): Promise<ApiResult<T>> {
  const res = await fetch(`${TARGET_URL}${path}`, {
    method: opts.method ?? (opts.body === undefined ? "GET" : "POST"),
    headers: {
      ...(opts.body === undefined ? {} : { "content-type": "application/json" }),
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: res.status, json, headers: res.headers };
}

let counter = 0;
export function uniqueEmail(tag = "u"): string {
  counter += 1;
  return `${tag}-${Date.now().toString(36)}-${counter}-${Math.random().toString(36).slice(2, 7)}@contract.test`;
}

export async function newUser(tag = "u") {
  const email = uniqueEmail(tag);
  const password = "Contract-pass-123";
  const r = await api("/api/auth/signup", { body: { email, password, name: `Fan ${tag}` } });
  if (r.status !== 201) throw new Error(`signup failed: ${r.status} ${JSON.stringify(r.json)}`);
  return { email, password, token: r.json.token as string, user: r.json.user };
}

export async function adminToken(): Promise<string> {
  const r = await api("/api/auth/login", { body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  if (r.status !== 200) throw new Error(`admin login failed: ${r.status}. Set ADMIN_EMAIL and ADMIN_PASSWORD.`);
  return r.json.token as string;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function getBalls(since: number, matchId = "demo"): Promise<Ball[]> {
  const r = await api(`/api/matches/${matchId}/balls?since=${since}`);
  if (r.status !== 200) throw new Error(`balls ${r.status}`);
  return r.json.balls as Ball[];
}

export async function latestSeq(matchId = "demo"): Promise<number> {
  const balls = await getBalls(0, matchId);
  return balls.length ? balls[balls.length - 1]!.seq : 0;
}

export function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return NaN;
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!;
}

export type Msg = { type: string; [k: string]: any };
export type Client = {
  ws: WebSocket;
  messages: Msg[];
  balls: { ball: Ball; recvAt: number }[];
  offset: number;
  open: Promise<void>;
  close: () => void;
  waitFor: (pred: (m: Msg) => boolean, ms: number) => Promise<Msg>;
  send: (m: unknown) => void;
};

export function connect(matchId: string, since: number, extra = ""): Client {
  const ws = new WebSocket(`${WS_URL}/ws?matchId=${matchId}&since=${since}${extra}`);
  const messages: Msg[] = [];
  const balls: { ball: Ball; recvAt: number }[] = [];
  const waiters: { pred: (m: Msg) => boolean; res: (m: Msg) => void }[] = [];
  const client = { ws, messages, balls, offset: 0 } as Client;
  client.open = new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
  ws.on("message", (data) => {
    const recvAt = Date.now();
    const m = JSON.parse(data.toString()) as Msg;
    messages.push(m);
    if (m.type === "ball") balls.push({ ball: m as unknown as Ball, recvAt });
    for (let i = waiters.length - 1; i >= 0; i--) {
      if (waiters[i]!.pred(m)) { waiters[i]!.res(m); waiters.splice(i, 1); }
    }
  });
  client.close = () => ws.close();
  client.send = (m) => ws.send(JSON.stringify(m));
  client.waitFor = (pred, ms) =>
    new Promise<Msg>((resolve, reject) => {
      const found = messages.find(pred);
      if (found) return resolve(found);
      const t = setTimeout(() => reject(new Error("timed out waiting for message")), ms);
      waiters.push({ pred, res: (m) => { clearTimeout(t); resolve(m); } });
    });
  return client;
}

/** Clock offset (server minus local, ms) from the fastest of 5 ping round trips. */
export async function syncClock(c: Client): Promise<number> {
  let best = { rtt: Infinity, offset: 0 };
  for (let i = 0; i < 5; i++) {
    const t = Date.now();
    c.send({ type: "ping", t });
    const pong = await c.waitFor((m) => m.type === "pong" && m.t === t, 5000);
    const rtt = Date.now() - t;
    if (rtt < best.rtt) best = { rtt, offset: (pong.serverTime as number) - (t + rtt / 2) };
  }
  c.offset = best.offset;
  return best.offset;
}

/** The over that is open for predictions, derived from the latest ball. */
export function nextOver(b: Ball): { innings: 1 | 2; over: number } {
  if (b.runEnd) return { innings: 1, over: 1 };
  if (b.inningsEnd && b.innings === 1) return { innings: 2, over: 1 };
  if (b.over >= 20 && b.innings === 1) return { innings: 2, over: 1 };
  if (b.over >= 20) return { innings: 1, over: 1 };
  return { innings: b.innings, over: b.over + 1 };
}

/** Wait until the latest ball is early in an over, so the next over stays open for a while. */
export async function waitForEarlyOver(maxMs = 60_000): Promise<Ball> {
  const end = Date.now() + maxMs;
  while (Date.now() < end) {
    const balls = await getBalls(Math.max(0, (await latestSeq()) - 1));
    const b = balls[balls.length - 1];
    if (b && b.ballInOver <= 2 && !b.overEnd && !b.inningsEnd && !b.runEnd) return b;
    await sleep(500);
  }
  throw new Error("no early-over ball seen in time");
}

export function runsInOver(balls: Ball[], runId: number, innings: number, over: number): number {
  return balls
    .filter((b) => b.runId === runId && b.innings === innings && b.over === over)
    .reduce((s, b) => s + b.runsBat + b.extras, 0);
}
