import type { Sql } from "postgres";
import type { QuotaStore } from "@krikbuzz/ai";

/** Counts every call per model per day in Postgres. The limit covers all purposes for that model. */
export function pgQuota(sql: Sql): QuotaStore {
  return {
    async tryTake(day, provider, model, purpose, limit) {
      const [used] = await sql<Array<{ n: string }>>`select coalesce(sum(calls), 0) as n from ai_calls where day = ${day} and model = ${model}`;
      if (Number(used?.n ?? 0) >= limit) return false;
      await sql`insert into ai_calls (day, provider, model, purpose, calls) values (${day}, ${provider}, ${model}, ${purpose}, 1)
        on conflict (day, model, purpose) do update set calls = ai_calls.calls + 1`;
      return true;
    },
  };
}
