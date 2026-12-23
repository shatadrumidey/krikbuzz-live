import type { Sql } from "postgres";

/** Counts every call per model per day in Postgres. The limit covers all purposes for that model. */
export function pgQuota(sql: Sql) {
  return {
    async tryTake(day: string, provider: string, model: string, purpose: string, limit: number): Promise<boolean> {
      const [used] = await sql<Array<{ n: string }>>`select coalesce(sum(calls), 0) as n from ai_calls where day = ${day} and model = ${model}`;
      if (Number(used?.n ?? 0) >= limit) return false;
      await sql`insert into ai_calls (day, provider, model, purpose, calls) values (${day}, ${provider}, ${model}, ${purpose}, 1)
        on conflict (day, model, purpose) do update set calls = ai_calls.calls + 1`;
      return true;
    },
  };
}
