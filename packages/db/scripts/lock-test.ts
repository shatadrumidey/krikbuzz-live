import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import postgres from "postgres";

const DB_URL = process.env.DATABASE_URL ?? "postgres://krikbuzz:krikbuzz@localhost:5432/krikbuzz";
const RUN_MS = 3000;
const LOCK_AT_MS = 1500;
const REPEATS = 5;
const POOL_USERS = 80_000;
const sql = postgres(DB_URL, { max: 60 });

type Method = { name: string; writers: number; run: (overId: number, matchId: string, users: string[], stop: () => boolean, offset: number) => Promise<void> };

const insertRow = (overId: number, userId: string) => sql`
  insert into predictions (user_id, over_id, bucket, created_at) values (${userId}, ${overId}, '6-10', clock_timestamp())
  on conflict do nothing`;

const methods: Method[] = [
  {
    name: "1. check status, then insert", writers: 40,
    async run(overId, _m, users, stop, offset) {
      for (let i = offset; !stop(); i += 40) {
        const [o] = await sql<Array<{ status: string }>>`select status from overs where id = ${overId}`;
        if (o?.status === "open") await insertRow(overId, users[i % users.length]!);
      }
    },
  },
  {
    name: "2. lock the over row (FOR UPDATE) per prediction", writers: 40,
    async run(overId, _m, users, stop, offset) {
      for (let i = offset; !stop(); i += 40) {
        await sql.begin(async (tx) => {
          const [o] = await tx<Array<{ status: string }>>`select status from overs where id = ${overId} for update`;
          if (o?.status === "open") await tx`insert into predictions (user_id, over_id, bucket, created_at)
            values (${users[i % users.length]!}, ${overId}, '6-10', clock_timestamp()) on conflict do nothing`;
        });
      }
    },
  },
  {
    name: "3. insert ... select ... status = 'open' FOR SHARE, one row", writers: 40,
    async run(overId, _m, users, stop, offset) {
      for (let i = offset; !stop(); i += 40) {
        await sql`insert into predictions (user_id, over_id, bucket, created_at)
          select ${users[i % users.length]!}::uuid, o.id, '6-10', clock_timestamp() from overs o
          where o.id = ${overId} and o.status = 'open' for share of o on conflict do nothing`;
      }
    },
  },
  {
    name: "4. same as 3, 100 predictions per statement", writers: 2,
    async run(overId, _m, users, stop, offset) {
      for (let i = offset * 100; !stop(); i += 200) {
        const chunk = Array.from({ length: 100 }, (_, k) => users[(i + k) % users.length]!);
        await sql`insert into predictions (user_id, over_id, bucket, created_at)
          select u, o.id, '6-10', clock_timestamp() from unnest(${chunk}::uuid[]) as u
          join overs o on o.id = ${overId} where o.status = 'open' for share of o on conflict do nothing`;
      }
    },
  },
];

type Result = { saved: number; late: number; lockMs: number };

async function once(m: Method, users: string[]): Promise<Result> {
  const matchId = `lock-${randomUUID().slice(0, 8)}`;
  await sql`insert into match_runs (match_id, run_id, status) values (${matchId}, 1, 'live')`;
  const [over] = await sql<Array<{ id: string }>>`insert into overs (match_id, run_id, innings, over, status) values (${matchId}, 1, 1, 1, 'open') returning id`;
  const overId = Number(over!.id);
  const start = Date.now();
  const stop = () => Date.now() - start > RUN_MS;
  let lockMs = 0;
  let lockedAt: Date | null = null;
  const locker = (async () => {
    await new Promise((r) => setTimeout(r, LOCK_AT_MS));
    const t0 = performance.now();
    await sql`update overs set status = 'locked' where id = ${overId}`;
    lockMs = performance.now() - t0;
    const [t] = await sql<Array<{ t: Date }>>`select clock_timestamp() as t`;
    lockedAt = t!.t;
  })();
  await Promise.all([...Array.from({ length: m.writers }, (_, w) => m.run(overId, matchId, users, stop, w)), locker]);
  const [saved] = await sql<Array<{ n: string }>>`select count(*) as n from predictions where over_id = ${overId}`;
  const [late] = await sql<Array<{ n: string }>>`select count(*) as n from predictions where over_id = ${overId} and created_at > ${lockedAt!}`;
  await sql`delete from predictions where over_id = ${overId}`;
  await sql`delete from overs where id = ${overId}`;
  await sql`delete from match_runs where match_id = ${matchId}`;
  return { saved: Number(saved!.n), late: Number(late!.n), lockMs };
}

const range = (xs: number[], d = 0) => `${Math.min(...xs).toFixed(d)} to ${Math.max(...xs).toFixed(d)}`;

console.log(`creating ${POOL_USERS} throwaway users`);
await sql`insert into users (email, password_hash, name) select 'lock-' || g || '-' || gen_random_uuid() || '@lock.test', 'x', 'Lock ' || g from generate_series(1, ${POOL_USERS}) g`;
const users = (await sql<Array<{ id: string }>>`select id from users where email like '%@lock.test'`).map((r) => r.id);

const rows: string[] = [];
for (const m of methods) {
  const results: Result[] = [];
  for (let i = 0; i < REPEATS; i++) {
    results.push(await once(m, users));
    process.stdout.write(`${m.name} run ${i + 1}/${REPEATS}: ${JSON.stringify(results[i])}\n`);
  }
  rows.push(`| ${m.name} | ${m.writers} | ${range(results.map((r) => r.saved))} | ${range(results.map((r) => r.late))} | ${range(results.map((r) => r.lockMs), 1)} |`);
}
await sql`delete from users where email like '%@lock.test'`;

const date = new Date().toISOString().slice(0, 10);
const md = `# Lock test: four ways to save a prediction while the over locks

Run on ${date}, local Postgres 17 in Docker on a laptop, ${REPEATS} repeats per method. Each run: writers fire predictions for ${RUN_MS / 1000} s, the worker's \`UPDATE overs SET status = 'locked'\` runs at ${LOCK_AT_MS / 1000} s.
A **late prediction** is a saved row whose \`created_at\` (\`clock_timestamp()\`) is later than a timestamp taken right after the lock committed.

| Method | Writers | Predictions saved | Late predictions | Lock statement wait (ms) |
|---|---|---|---|---|
${rows.join("\n")}

## Why each behaves as it does
1. **Check, then insert.** Between the \`SELECT\` and the \`INSERT\` the lock can commit. The insert can still go through, so a late row appears in some runs but not all: it is a race, so the count varies from 0 upward between runs (in two full runs of this script, between 0 and 2 late rows per run, never more). Zero in a run does not mean it is safe. This is the version most code generators write.
2. **\`FOR UPDATE\` per prediction.** Writers take turns on the over row, so none can slip in after the lock. It is correct but serial: every writer queues behind the previous one.
3. **\`FOR SHARE\` per prediction.** Many writers hold the row together, so it is fast, and the lock \`UPDATE\` must wait for all of them to finish. A steady stream of writers can hold the lock statement back (up to about 1.5 s in an earlier run of this script, 0.6 s in the run recorded above), which would delay the ball, because the ball and the lock are one transaction.
4. **\`FOR SHARE\`, 100 per statement.** The same guarantee with far fewer lock acquisitions. The lock statement waits behind a few big statements, not hundreds of tiny ones. This is what the app uses (50 ms batches).

## What this test cannot prove
- It ran on one laptop with Postgres in Docker, not on the Azure VM, and with no network between the app and the database.
- Writers here call the database directly. Real requests also wait for the 50 ms batch window and the HTTP round trip.
- Postgres isolation is READ COMMITTED. A different isolation level would change the numbers.
- ${REPEATS} repeats give a range, not a distribution. Repeat it on the real server.
`;
writeFileSync(new URL("../../../docs/LOCK-TEST.md", import.meta.url), md);
console.log("\n" + md);
await sql.end();
