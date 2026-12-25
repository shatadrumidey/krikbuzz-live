import os from "node:os";
import { readFileSync } from "node:fs";
import { Controller } from "./controller.js";
import { DEFAULTS, HISTOGRAM_MAX_MS, SHARES } from "./config.js";
import { type Env, Fan, type Stats } from "./fan.js";
import { watchLoop } from "./health.js";
import { type Rng, makeRng } from "./rng.js";
import { Histogram } from "./series.js";
import { FAN_TYPES } from "./types/registry.js";
import { buildStandsRun } from "./record.js";
import { verifyFan } from "./verify.js";

export type Options = {
  url: string; match: string; fans: number; minutes: number; rampPerSecond: number; seed: number;
  mode: "uniform" | "match-day"; record?: boolean; stay?: boolean; usersFile?: string; startLab?: { email: string; password: string };
  log?: (m: string) => void;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pct = (h: Histogram, p: number) => (h.total ? h.percentile(p) : null);

/** Largest-remainder rounding, so the counts add up to the fan total. */
export function countsFor(total: number, shares: Record<string, number>): Record<string, number> {
  const sum = Object.values(shares).reduce((a, b) => a + b, 0);
  const raw = Object.entries(shares).map(([k, v]) => ({ k, exact: (v / sum) * total }));
  const out: Record<string, number> = {};
  let used = 0;
  for (const r of raw) { out[r.k] = Math.floor(r.exact); used += out[r.k]!; }
  raw.sort((a, b) => (b.exact % 1) - (a.exact % 1));
  for (let i = 0; used < total; i = (i + 1) % raw.length, used++) out[raw[i]!.k]!++;
  return out;
}

async function json<T>(url: string, init?: RequestInit): Promise<{ status: number; body: T }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  return { status: res.status, body: (await res.json().catch(() => null)) as T };
}

async function startLab(o: Options): Promise<void> {
  const login = await json<{ token: string }>(`${o.url}/api/auth/login`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(o.startLab),
  });
  if (login.status !== 200) throw new Error(`admin login failed (${login.status})`);
  const r = await json<unknown>(`${o.url}/api/matches/${o.match}/simulate`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${login.body.token}` }, body: JSON.stringify({ fresh: true }),
  });
  if (r.status !== 200 && r.status !== 202) throw new Error(`simulate failed (${r.status})`);
}

async function latestOf(o: Options): Promise<number> {
  const r = await json<{ matches: Array<{ id: string; latestSeq: number }> }>(`${o.url}/api/matches`);
  const m = r.body?.matches.find((x) => x.id === o.match);
  if (!m) throw new Error(`no match called ${o.match}`);
  return m.latestSeq;
}

export async function runCrowd(o: Options) {
  const log = o.log ?? (() => {});
  const rng: Rng = makeRng(o.seed);
  const durationMs = o.minutes * 60_000;
  const urls = o.url.split(",").map((u) => u.trim().replace(/\/$/, ""));
  o = { ...o, url: urls[0]! };
  const wsUrls = urls.map((u) => u.replace(/^http/, "ws"));
  const wsUrl = wsUrls[0]!;

  if (o.startLab) {
    const before = await latestOf(o).catch(() => 0);
    await startLab(o);
    log(`Asked for a fresh ${o.match} match; waiting for it to bowl.`);
    for (let i = 0; i < 40 && (await latestOf(o)) <= before; i++) await sleep(500);
  }
  const startLatest = await latestOf(o);
  const controller = new Controller(wsUrl, o.match);
  await controller.connect(startLatest);

  const stats: Stats = { connectedNow: 0, connectedMax: 0, failedConnects: 0, reconnects: 0, serverClosed: 0, catchUpMs: [], http: new Map() };
  const liveDelay = new Histogram(HISTOGRAM_MAX_MS);
  const slowDelay = new Histogram(HISTOGRAM_MAX_MS);
  let stopped = false;
  const tokens: string[] = o.usersFile ? (JSON.parse(readFileSync(o.usersFile, "utf8")) as { tokens: string[] }).tokens : [];
  const tokenCursor = { n: 0 };
  const env: Env = {
    wsUrls, stay: !!o.stay, url: o.url, match: o.match, rng, stats, liveDelay, slowDelay,
    offset: () => controller.offset, latestSeq: () => controller.latestSeq, stopped: () => stopped,
    tokenFor: () => (tokens.length ? tokens[tokenCursor.n++ % tokens.length]! : null),
  };

  const shares = o.mode === "uniform" ? { steady: 1 } : SHARES;
  const counts = countsFor(o.fans, shares);
  const fans: Fan[] = [];
  const arrivals: Array<{ fan: Fan; at: number; wicket?: { within: number; by: number } }> = [];
  let id = 0;
  for (const [name, n] of Object.entries(counts)) {
    const type = FAN_TYPES[name]!;
    for (let i = 0; i < n; i++) {
      const fan = new Fan(id++, name, env);
      if (type.needsToken) fan.token = env.tokenFor(fan);
      fans.push(fan);
      const a = type.arrival(rng, { durationMs, mode: o.mode });
      arrivals.push("at" in a ? { fan, at: a.at } : { fan, at: a.orBy, wicket: { within: a.afterWicketWithinMs, by: a.orBy } });
    }
  }
  const missingTokens = fans.filter((f) => FAN_TYPES[f.type]!.needsToken && !f.token).length;
  if (missingTokens) log(`Warning: ${missingTokens} fans need a token but no users file was given; their HTTP calls will fail with 401.`);

  const byType = new Map<string, Fan[]>();
  for (const f of fans) (byType.get(f.type) ?? byType.set(f.type, []).get(f.type)!).push(f);
  const started = new Set<number>();
  const startFan = (fan: Fan) => {
    if (started.has(fan.id)) return;
    started.add(fan.id);
    const type = FAN_TYPES[fan.type]!;
    fan.open();
    type.start?.(fan, rng, { durationMs, mode: o.mode });
    const leave = type.leaving?.(rng, { durationMs, mode: o.mode });
    if (leave) fan.after(leave, () => fan.close());
  };

  let wicketPending: Array<{ fan: Fan; within: number }> = arrivals.filter((a) => a.wicket).map((a) => ({ fan: a.fan, within: a.wicket!.within }));
  controller.onBall((m) => {
    for (const [name, group] of byType) {
      const type = FAN_TYPES[name]!;
      if (type.onBall) for (const f of group) if (f.connected) type.onBall(f, m, rng);
    }
    if (m.wicket && wicketPending.length) {
      // Everyone waiting for a wicket arrives together, within the next few seconds.
      for (const w of wicketPending) w.fan.after(rng() * w.within, () => startFan(w.fan));
      wicketPending = [];
    }
  });

  const loop = watchLoop();
  const t0 = Date.now();
  const timed = arrivals.filter((a) => !a.wicket).sort((a, b) => a.at - b.at);
  const late = arrivals.filter((a) => a.wicket);
  let next = 0;
  let lastReport = t0;
  let lastRampTick = t0;
  let budget = 0;
  while (Date.now() - t0 < durationMs) {
    const now = Date.now();
    budget += ((now - lastRampTick) / 1000) * o.rampPerSecond;
    lastRampTick = now;
    while (next < timed.length && timed[next]!.at <= now - t0 && budget >= 1) { startFan(timed[next]!.fan); next++; budget--; }
    budget = Math.min(budget, o.rampPerSecond);
    for (const a of late) if (now - t0 >= a.at) startFan(a.fan); // no wicket came in time
    if (now - lastReport >= 5000) {
      lastReport = now;
      log(`${Math.round((now - t0) / 1000)}s  connected ${stats.connectedNow}/${fans.length}  latest ball ${controller.latestSeq}  reconnects ${stats.reconnects}  failed connects ${stats.failedConnects}`);
    }
    await sleep(25);
  }

  await sleep(DEFAULTS.graceMs);
  stopped = true;
  const stopAt = Date.now() + controller.offset;
  const health = loop.stop();
  const atEnd = fans.map((f) => f.connected);
  for (const f of fans) f.close();
  controller.close();

  // The reference: what the server says was bowled, from the earliest ball any fan started with.
  let minFirst = Infinity;
  for (const f of fans) if (f.seqs.length) minFirst = Math.min(minFirst, f.seqs.at(0));
  const since = Number.isFinite(minFirst) ? Math.max(0, minFirst - 1) : controller.latestSeq;
  const ref = await json<{ balls: Array<{ seq: number; bowledAt: string }> }>(`${o.url}/api/matches/${o.match}/balls?since=${since}`);
  const reference = new Set<number>();
  let refEnd = 0;
  for (const b of ref.body.balls) {
    reference.add(b.seq);
    if (Date.parse(b.bowledAt) <= stopAt - 1500) refEnd = Math.max(refEnd, b.seq); // the newest balls may still be in flight
  }

  const stands = o.record ? buildStandsRun({
    fans: fans.map((f, i) => ({ seat: f.seat, seqs: f.seqs, delays: f.delays, checkTail: atEnd[i]! && !f.slow })),
    reference: ref.body.balls.map((b) => ({ seq: b.seq, bowledAt: Date.parse(b.bowledAt) })).filter((b) => b.seq > since && b.seq <= refEnd),
    refEnd, match: o.match, servers: urls.length, recordedAt: new Date().toISOString(),
    machine: `${os.cpus().length} cores, ${Math.round(os.totalmem() / 2 ** 30)} GB, ${process.platform}`,
  }) : null;
  const total = { missing: 0, repeated: 0, outOfOrder: 0, unknown: 0, received: 0, neverConnected: 0 };
  const perType: Record<string, { fans: number; missing: number; repeated: number; outOfOrder: number; reconnects: number }> = {};
  fans.forEach((f, i) => {
    const slowOrLeft = f.slow;
    const v = verifyFan(f.seqs, reference, atEnd[i] && !slowOrLeft ? refEnd : 0);
    total.missing += v.missing; total.repeated += v.repeated; total.outOfOrder += v.outOfOrder; total.unknown += v.unknown; total.received += v.received;
    if (!f.everConnected) total.neverConnected++;
    const t = (perType[f.type] ??= { fans: 0, missing: 0, repeated: 0, outOfOrder: 0, reconnects: 0 });
    t.fans++; t.missing += v.missing; t.repeated += v.repeated; t.outOfOrder += v.outOfOrder; t.reconnects += f.reconnects;
  });

  const catchUp = [...stats.catchUpMs].sort((a, b) => a - b);
  const http: Record<string, Record<string, number>> = {};
  for (const [label, byStatus] of stats.http) http[label] = Object.fromEntries([...byStatus].sort((a, b) => a[0] - b[0]).map(([s, n]) => [String(s), n]));

  return {
    when: new Date().toISOString(),
    machine: { cpus: os.cpus().length, cpuModel: os.cpus()[0]?.model, memoryGB: Math.round(os.totalmem() / 2 ** 30), node: process.version, platform: process.platform },
    config: { url: o.url, match: o.match, fans: o.fans, minutes: o.minutes, mode: o.mode, seed: o.seed, rampPerSecond: o.rampPerSecond, shares: o.mode === "uniform" ? { steady: 1 } : SHARES, counts },
    crowdTool: { eventLoopP50Ms: +health.p50.toFixed(1), eventLoopP99Ms: +health.p99.toFixed(1), eventLoopMaxMs: +health.max.toFixed(1), healthy: health.healthy },
    connections: { maxConnected: stats.connectedMax, neverConnected: total.neverConnected, failedAttempts: stats.failedConnects, reconnects: stats.reconnects, closedByServer: stats.serverClosed },
    delayMs: {
      live: { balls: liveDelay.total, p50: pct(liveDelay, 50), p99: pct(liveDelay, 99), max: liveDelay.total ? Math.round(liveDelay.max) : null },
      slowPhones: { balls: slowDelay.total, p50: pct(slowDelay, 50), p99: pct(slowDelay, 99), max: slowDelay.total ? Math.round(slowDelay.max) : null },
    },
    catchUpMs: { count: catchUp.length, p50: catchUp[Math.floor(catchUp.length / 2)] ?? null, max: catchUp[catchUp.length - 1] ?? null },
    correctness: { received: total.received, missing: total.missing, repeated: total.repeated, outOfOrder: total.outOfOrder, notInDatabase: total.unknown },
    http, perType,
    _fans: fans,
    _stands: stands,
  };
}

export type Results = Awaited<ReturnType<typeof runCrowd>>;
