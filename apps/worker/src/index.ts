import { connect, matchRuns } from "@krikbuzz/db";
import { and, eq, inArray } from "drizzle-orm";
import { Redis } from "ioredis";
import {
  CONTROL_POLL_MS, DATABASE_URL, LAB_MAX_MS, LEADER_HEARTBEAT_MS, LEADER_LOCK_KEY, LEADER_POLL_MS, REDIS_URL,
} from "./config.js";
import { MatchLoop } from "./loop.js";
import { pushWicket, vapidFrom, webSend } from "./push.js";

const log = (msg: string) => console.log(`${new Date().toISOString()} ${msg}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const { sql, db } = connect(DATABASE_URL, 6);
const redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: false });
redis.on("error", () => {});

/** Whoever holds the Postgres advisory lock on this connection is the leader. The lock dies with the connection. */
const lockConn = await sql.reserve();
async function becomeLeader(): Promise<void> {
  for (;;) {
    const [row] = await lockConn`select pg_try_advisory_lock(${LEADER_LOCK_KEY}) as ok`;
    if (row?.ok) return;
    await sleep(LEADER_POLL_MS);
  }
}

log("worker starting, waiting to lead");
await becomeLeader();
log("this worker is the leader");

const vapid = vapidFrom(process.env);
const send = vapid && webSend(vapid);
const demo = new MatchLoop("demo", db, sql, redis, log, send ? { onBall: (ball) => void pushWicket(sql, ball, send, log) } : {});
await demo.init();
void demo.run();

let lab: MatchLoop | null = null;
async function watchLab() {
  for (;;) {
    await sleep(CONTROL_POLL_MS);
    if (lab) continue;
    const [row] = await db.select().from(matchRuns)
      .where(and(eq(matchRuns.matchId, "lab"), inArray(matchRuns.status, ["pending", "live"]))).limit(1);
    if (!row) continue;
    const loop = new MatchLoop("lab", db, sql, redis, log, { maxMs: LAB_MAX_MS });
    await loop.init();
    lab = loop;
    void loop.run().finally(() => { lab = null; });
  }
}
void watchLab();

// Losing the connection means losing the lock, so stop rather than risk two leaders.
setInterval(async () => {
  try {
    const [row] = await lockConn`select pg_backend_pid() as pid`;
    if (!row) throw new Error("no heartbeat");
  } catch (err) {
    log(`lost the database connection (${(err as Error).message}); exiting`);
    process.exit(1);
  }
}, LEADER_HEARTBEAT_MS);

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => { demo.stop(); lab?.stop(); setTimeout(() => process.exit(0), 300); });
}
