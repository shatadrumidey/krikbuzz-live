import { sql as dsql } from "drizzle-orm";
import type { Sql } from "postgres";
import type { Bucket } from "@krikbuzz/shared";

export type PredictionRequest = { userId: string; innings: number; over: number; bucket: Bucket };
export type SavedPrediction = {
  id: number; userId: string; innings: number; over: number; runId: number; bucket: Bucket; createdAt: Date;
};

/**
 * Save many predictions in one statement. The join takes a shared row lock on each open over,
 * so the worker's UPDATE ... SET status = 'locked' either waits for this batch or runs first,
 * in which case the over is no longer open and nothing is saved.
 */
export async function insertPredictionBatch(sql: Sql, matchId: string, rows: PredictionRequest[]): Promise<SavedPrediction[]> {
  if (!rows.length) return [];
  const saved = await sql<Array<{ id: string; user_id: string; bucket: Bucket; created_at: Date | string; innings: number; over: number; run_id: number }>>`
    with ins as (
      insert into predictions (user_id, over_id, bucket, created_at)
      select v.user_id, o.id, v.bucket, clock_timestamp()
      from unnest(
        ${rows.map((r) => r.userId)}::uuid[], ${rows.map((r) => r.innings)}::int[],
        ${rows.map((r) => r.over)}::int[], ${rows.map((r) => r.bucket)}::text[]
      ) as v(user_id, innings, over, bucket)
      join overs o on o.match_id = ${matchId}
        and o.run_id = (select max(run_id) from match_runs where match_id = ${matchId} and status = 'live')
        and o.innings = v.innings and o.over = v.over
      where o.status = 'open'
      for share of o
      on conflict (user_id, over_id) do nothing
      returning id, user_id, over_id, bucket, created_at
    )
    select ins.id, ins.user_id, ins.bucket, ins.created_at, o.innings, o.over, o.run_id
    from ins join overs o on o.id = ins.over_id`;
  return saved.map((r) => ({
    id: Number(r.id), userId: r.user_id, innings: r.innings, over: r.over, runId: r.run_id, bucket: r.bucket, createdAt: new Date(r.created_at),
  }));
}

export type OverStatus = "open" | "locked" | "scored" | "void";

/** Why a request was not saved: the over is missing (not_open), still open (duplicate), or already closed (locked). */
export async function overStatuses(sql: Sql, matchId: string, wanted: Array<{ innings: number; over: number }>) {
  if (!wanted.length) return new Map<string, OverStatus>();
  const rows = await sql<Array<{ innings: number; over: number; status: OverStatus }>>`
    select o.innings, o.over, o.status from overs o
    join unnest(${wanted.map((w) => w.innings)}::int[], ${wanted.map((w) => w.over)}::int[]) as v(innings, over)
      on o.innings = v.innings and o.over = v.over
    where o.match_id = ${matchId}
      and o.run_id = (select max(run_id) from match_runs where match_id = ${matchId} and status = 'live')`;
  return new Map(rows.map((r) => [`${r.innings}:${r.over}`, r.status]));
}

/** Mark finished overs as scored with their runs, then award points. Safe to run twice. */
export function scoringStatements(matchId: string, runId: number, opts: { force?: boolean } = {}) {
  const finished = opts.force
    ? dsql`true`
    : dsql`exists (select 1 from balls b where b.match_id = o.match_id and b.run_id = o.run_id
        and b.innings = o.innings and b.over = o.over and (b.payload->>'overEnd')::boolean)`;
  const overs = dsql`
    update overs o set status = 'scored', runs = coalesce((
      select sum((b.payload->>'runsBat')::int + (b.payload->>'extras')::int) from balls b
      where b.match_id = o.match_id and b.run_id = o.run_id and b.innings = o.innings and b.over = o.over), 0)
    where o.match_id = ${matchId} and o.run_id = ${runId} and o.status = 'locked' and ${finished}`;
  const points = dsql`
    update predictions p set points = case
        when p.bucket = a.actual then 10
        when (p.bucket, a.actual) in (('0-5','6-10'), ('6-10','0-5'), ('6-10','11+'), ('11+','6-10')) then 3
        else 0 end
    from (select id, case when runs <= 5 then '0-5' when runs <= 10 then '6-10' else '11+' end as actual
          from overs where match_id = ${matchId} and run_id = ${runId} and status = 'scored') a
    where p.over_id = a.id and p.points is null`;
  return [overs, points];
}
