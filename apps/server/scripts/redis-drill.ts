import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";

// Usage: pnpm drill:redis [--urls http://localhost:3001,http://localhost:3002] [--fans 20] [--before 12] [--outage 20] [--after 25]
const arg = (name: string, fallback: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1]! : fallback; };
const URLS = arg("urls", "http://localhost:3001,http://localhost:3002").split(",");
const FANS = Number(arg("fans", "20"));
const BEFORE_S = Number(arg("before", "12"));
const OUTAGE_S = Number(arg("outage", "20"));
const AFTER_S = Number(arg("after", "25"));
const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

type Phase = "before" | "outage" | "after";
let phase: Phase = "before";
type Fan = { url: string; seqs: number[]; delays: Record<Phase, number[]>; commentary: number; closed: boolean };
const fans: Fan[] = [];

function percentile(xs: number[], p: number): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]!;
}

async function latestSeq(url: string): Promise<number> {
  const res = await fetch(`${url}/api/matches`);
  const j = (await res.json()) as { matches: Array<{ id: string; latestSeq: number }> };
  return j.matches.find((m) => m.id === "demo")!.latestSeq;
}

function startFan(url: string, since: number): Fan {
  const fan: Fan = { url, seqs: [], delays: { before: [], outage: [], after: [] }, commentary: 0, closed: false };
  const ws = new WebSocket(`${url.replace(/^http/, "ws")}/ws?matchId=demo&since=${since}`);
  ws.on("message", (d) => {
    const m = JSON.parse(d.toString()) as { type: string; seq?: number; bowledAt?: string };
    if (m.type === "commentary") fan.commentary++;
    if (m.type !== "ball") return;
    fan.seqs.push(m.seq!);
    fan.delays[phase].push(Date.now() - Date.parse(m.bowledAt!));
  });
  ws.on("close", () => { fan.closed = true; });
  ws.on("error", () => { fan.closed = true; });
  fans.push(fan);
  return fan;
}

const docker = (verb: "stop" | "start") => {
  const r = spawnSync("docker", ["compose", verb, "redis"], { cwd: REPO_ROOT, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`docker compose ${verb} redis failed: ${r.stderr}`);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const http: Array<{ phase: Phase; url: string; ok: boolean; ms: number }> = [];
async function probe() {
  for (const url of URLS) {
    const t = Date.now();
    try {
      const r = await fetch(`${url}/api/matches/demo/balls?since=${await latestSeq(url) - 1}`);
      const j = (await r.json()) as { balls: unknown[] };
      http.push({ phase, url, ok: r.ok && Array.isArray(j.balls), ms: Date.now() - t });
    } catch { http.push({ phase, url, ok: false, ms: Date.now() - t }); }
  }
}

console.log(`Drill: ${FANS} fans on each of ${URLS.length} servers. ${BEFORE_S}s normal, ${OUTAGE_S}s with Redis stopped, ${AFTER_S}s after it returns.`);
const starts = await Promise.all(URLS.map((u) => latestSeq(u)));
const firstSeq = Math.min(...starts);
for (const url of URLS) for (let i = 0; i < FANS; i++) startFan(url, firstSeq);

const tick = setInterval(() => void probe(), 2000);
await sleep(BEFORE_S * 1000);
phase = "outage";
console.log("Stopping Redis now.");
docker("stop");
await sleep(OUTAGE_S * 1000);
phase = "after";
console.log("Starting Redis again.");
docker("start");
await sleep(AFTER_S * 1000);
clearInterval(tick);

// A fan that never connected or got cut off is a failure; so is any gap, repeat or reorder.
const final = await Promise.all(URLS.map((u) => latestSeq(u)));
let bad = 0;
const report = (label: string, rows: Fan[]) => {
  const all = rows.flatMap((f) => f.seqs);
  let missing = 0, repeated = 0, outOfOrder = 0;
  for (const f of rows) {
    const seen = new Set<number>();
    f.seqs.forEach((s, i) => {
      if (seen.has(s)) repeated++;
      seen.add(s);
      if (i > 0 && s < f.seqs[i - 1]!) outOfOrder++;
    });
    const first = f.seqs[0] ?? 0;
    const last = f.seqs[f.seqs.length - 1] ?? 0;
    for (let s = first; s <= last; s++) if (!seen.has(s)) missing++;
    if (f.closed || f.seqs.length === 0) bad++;
  }
  const delay = (p: Phase) => rows.flatMap((f) => f.delays[p]);
  const fmt = (p: Phase) => { const d = delay(p); return d.length ? `${p}: n=${d.length} p50=${percentile(d, 50)}ms p99=${percentile(d, 99)}ms` : `${p}: no balls`; };
  console.log(`${label}: ${rows.length} fans, ${all.length} balls received, missing ${missing}, repeated ${repeated}, out of order ${outOfOrder}, dropped connections ${rows.filter((f) => f.closed).length}`);
  console.log(`   ${fmt("before")} | ${fmt("outage")} | ${fmt("after")}`);
  bad += missing + repeated + outOfOrder;
};
URLS.forEach((u, i) => report(`server ${i + 1} (${u})`, fans.filter((f) => f.url === u)));
for (const p of ["before", "outage", "after"] as const) {
  const rows = http.filter((h) => h.phase === p);
  const failed = rows.filter((h) => !h.ok).length;
  console.log(`HTTP ${p}: ${rows.length - failed}/${rows.length} answered, slowest ${Math.max(0, ...rows.map((h) => h.ms))}ms`);
  bad += failed;
}
// Back to normal means the live path is working again: after the outage the p99 must be well under the 3 s poll.
const afterLate = percentile(fans.flatMap((f) => f.delays.after.slice(-3)), 99);
console.log(`Last balls after recovery: p99 ${afterLate}ms (a poll-only server would show up to 3000ms)`);
if (!(afterLate < 1500)) { console.log("Redis did not come back into use."); bad++; }
console.log(`Servers ended at seq ${final.join(", ")}`);
for (const f of fans) f.closed = true;
console.log(bad === 0 ? "PASS" : `FAIL (${bad} problems)`);
process.exit(bad === 0 ? 0 : 1);
