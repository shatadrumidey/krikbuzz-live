import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULTS } from "./config.js";
import { runCrowd } from "./run.js";

const { values } = parseArgs({
  options: {
    url: { type: "string", default: DEFAULTS.url },
    match: { type: "string", default: DEFAULTS.match },
    fans: { type: "string", default: String(DEFAULTS.fans) },
    mode: { type: "string", default: DEFAULTS.mode },
    minutes: { type: "string", default: String(DEFAULTS.minutes) },
    seed: { type: "string", default: String(DEFAULTS.seed) },
    "ramp-per-second": { type: "string", default: String(DEFAULTS.rampPerSecond) },
    out: { type: "string" },
    record: { type: "string" },
    stay: { type: "boolean", default: false },
    users: { type: "string" },
    start: { type: "boolean", default: false },
    help: { type: "boolean", default: false },
  },
});

if (values.help) {
  console.log(`pnpm crowd --url http://localhost:3001 --match lab --fans 200 --mode uniform|match-day --minutes 3 --seed 1 --ramp-per-second 200 --out results.json
  --users path               pre-made test fans for the types that chat and predict (default crowd/users.json, made by pnpm crowd:users)
  --url a,b                  more than one server: fans spread over them, and move to the next when theirs goes down
  --stay                     with --url a,b: a fan whose server goes down keeps trying that server and does not move to the other
  --record path              write the run for The Stands (one byte per seat per ball) to a file
  --start                    ask for a fresh match first (uses ADMIN_EMAIL and ADMIN_PASSWORD from the environment)`);
  process.exit(0);
}
if (values.mode !== "uniform" && values.mode !== "match-day") throw new Error("--mode must be uniform or match-day");
const num = (name: string, v: string) => { const n = Number(v); if (!Number.isFinite(n) || n <= 0) throw new Error(`--${name} must be a positive number`); return n; };
if (values.start && !(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD)) throw new Error("--start needs ADMIN_EMAIL and ADMIN_PASSWORD in the environment");

const defaultUsers = fileURLToPath(new URL("../users.json", import.meta.url));
const r = await runCrowd({
  url: values.url!, match: values.match!, fans: num("fans", values.fans!), minutes: num("minutes", values.minutes!),
  rampPerSecond: num("ramp-per-second", values["ramp-per-second"]!), seed: num("seed", values.seed!), mode: values.mode, record: !!values.record, stay: values.stay,
  usersFile: values.users ?? (existsSync(defaultUsers) ? defaultUsers : undefined),
  startLab: values.start ? { email: process.env.ADMIN_EMAIL!, password: process.env.ADMIN_PASSWORD! } : undefined,
  log: (m) => console.log(m),
});
const { _fans, _stands, ...out } = r;
if (values.out) { mkdirSync(dirname(values.out), { recursive: true }); writeFileSync(values.out, JSON.stringify(out, null, 2)); }
if (values.record) {
  if (_stands) { mkdirSync(dirname(values.record), { recursive: true }); writeFileSync(values.record, JSON.stringify(_stands)); console.log(`Recorded run for The Stands: ${_stands.balls.length} balls, ${_stands.source.fans} fans, written to ${values.record}`); }
  else console.log("Nothing to record: no fan had a seat and a ball, or the database returned no balls for the window.");
}

const d = out.delayMs.live;
console.log("\n=== Crowd result ===");
console.log(`Fans ${out.config.fans} (${out.config.mode}), ${out.config.minutes} min, match ${out.config.match}. Mix: ${Object.entries(out.config.counts).map(([k, n]) => `${k} ${n}`).join(", ")}`);
console.log(`Connected at most ${out.connections.maxConnected}; never connected ${out.connections.neverConnected}; failed attempts ${out.connections.failedAttempts}; reconnects ${out.connections.reconnects}; closed by server ${out.connections.closedByServer}`);
console.log(`Delay of live balls: p50 ${d.p50} ms, p99 ${d.p99} ms, max ${d.max} ms (${d.balls} balls). Slow phones: p50 ${out.delayMs.slowPhones.p50} ms, max ${out.delayMs.slowPhones.max} ms`);
console.log(`Catch-up after connect: ${out.catchUpMs.count} times, p50 ${out.catchUpMs.p50} ms, max ${out.catchUpMs.max} ms`);
console.log(`Correctness: received ${out.correctness.received}, missing ${out.correctness.missing}, repeated ${out.correctness.repeated}, out of order ${out.correctness.outOfOrder}, not in database ${out.correctness.notInDatabase}`);
if (Object.keys(out.http).length) console.log(`HTTP by action and status: ${JSON.stringify(out.http)}`);
console.log(`Crowd tool event loop: p50 ${out.crowdTool.eventLoopP50Ms} ms, p99 ${out.crowdTool.eventLoopP99Ms} ms, max ${out.crowdTool.eventLoopMaxMs} ms`);
if (!out.crowdTool.healthy) console.log("WARNING: the crowd tool itself was stalling. These delays cannot be trusted. Use a bigger machine or fewer fans.");
const bad = out.correctness.missing + out.correctness.repeated + out.correctness.outOfOrder + out.correctness.notInDatabase + out.connections.neverConnected;
console.log(bad === 0 ? "PASS" : `FAIL (${bad} problems)`);
process.exit(bad === 0 ? 0 : 1);
