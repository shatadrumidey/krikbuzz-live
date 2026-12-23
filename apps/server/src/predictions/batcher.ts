import type { Sql } from "postgres";
import { type PredictionRequest, type SavedPrediction, insertPredictionBatch, overStatuses } from "@krikbuzz/db";

export const BATCH_WAIT_MS = 50;
export const BATCH_MAX_ROWS = 500;

export type Outcome =
  | { ok: true; prediction: SavedPrediction }
  | { ok: false; reason: "duplicate" | "locked" | "not_open" };

type Pending = { req: PredictionRequest; resolve: (o: Outcome) => void; reject: (e: unknown) => void };
type Queue = { items: Pending[]; timer: NodeJS.Timeout | null };

/** Collects predictions for 50 ms (or 500 rows) and saves them in one statement. */
export class PredictionBatcher {
  private queues = new Map<string, Queue>();
  constructor(private sql: Sql, private waitMs = BATCH_WAIT_MS, private maxRows = BATCH_MAX_ROWS) {}

  submit(matchId: string, req: PredictionRequest): Promise<Outcome> {
    return new Promise((resolve, reject) => {
      let q = this.queues.get(matchId);
      if (!q) this.queues.set(matchId, (q = { items: [], timer: null }));
      q.items.push({ req, resolve, reject });
      if (q.items.length >= this.maxRows) void this.flush(matchId);
      else if (!q.timer) q.timer = setTimeout(() => void this.flush(matchId), this.waitMs);
    });
  }

  private async flush(matchId: string): Promise<void> {
    const q = this.queues.get(matchId);
    if (!q || !q.items.length) return;
    if (q.timer) clearTimeout(q.timer);
    this.queues.delete(matchId);
    const items = q.items;
    try {
      const saved = await insertPredictionBatch(this.sql, matchId, items.map((i) => i.req));
      const byKey = new Map(saved.map((s) => [`${s.userId}|${s.innings}|${s.over}`, s]));
      const failed: Pending[] = [];
      for (const item of items) {
        const key = `${item.req.userId}|${item.req.innings}|${item.req.over}`;
        const hit = byKey.get(key);
        if (hit) { byKey.delete(key); item.resolve({ ok: true, prediction: hit }); } else failed.push(item);
      }
      if (!failed.length) return;
      const statuses = await overStatuses(this.sql, matchId, failed.map((f) => ({ innings: f.req.innings, over: f.req.over })));
      for (const f of failed) {
        const status = statuses.get(`${f.req.innings}:${f.req.over}`);
        f.resolve({ ok: false, reason: status === undefined ? "not_open" : status === "open" ? "duplicate" : "locked" });
      }
    } catch (err) {
      for (const i of items) i.reject(err);
    }
  }
}
