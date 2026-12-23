import type { Sql } from "postgres";

export type LeaderRow = { userId: string; name: string; points: number; rank: number };
export type Scope = "all" | "run";

const BASE = (sql: Sql, matchId: string, scope: Scope) => sql`
  select u.id as user_id, u.name, sum(p.points)::int as points,
         row_number() over (order by sum(p.points) desc, max(p.created_at) asc, u.id) as rank
  from predictions p
  join overs o on o.id = p.over_id
  join match_runs r on r.match_id = o.match_id and r.run_id = o.run_id
  join users u on u.id = p.user_id
  where o.match_id = ${matchId} and p.points is not null
    and ${scope === "all"
      ? sql`r.is_repeat = 0`
      : sql`o.run_id = (select max(run_id) from match_runs where match_id = ${matchId} and status = 'live')`}
  group by u.id, u.name`;

/** Highest points first. Equal points: whoever scored them earlier ranks higher. */
export async function topLeaders(sql: Sql, matchId: string, scope: Scope, limit = 50): Promise<LeaderRow[]> {
  const rows = await sql<Array<{ user_id: string; name: string; points: number; rank: string }>>`
    select * from (${BASE(sql, matchId, scope)}) t order by rank limit ${limit}`;
  return rows.map((r) => ({ userId: r.user_id, name: r.name, points: r.points, rank: Number(r.rank) }));
}

export async function rankOf(sql: Sql, matchId: string, scope: Scope, userId: string): Promise<LeaderRow | null> {
  const rows = await sql<Array<{ user_id: string; name: string; points: number; rank: string }>>`
    select * from (${BASE(sql, matchId, scope)}) t where user_id = ${userId}`;
  const r = rows[0];
  return r ? { userId: r.user_id, name: r.name, points: r.points, rank: Number(r.rank) } : null;
}
