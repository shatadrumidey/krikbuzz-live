import { describe, expect, it, vi } from "vitest";
import type { Sql } from "postgres";
import type { Ball } from "@krikbuzz/shared";
import { pushWicket, vapidFrom, wicketMessage } from "./push.js";

const ball = (wicket: Ball["wicket"]) =>
  ({ matchId: "demo", wicket, overLabel: "4.2", bowler: "R. Khan", score: { runs: 31, wickets: 2 } }) as Ball;
const wicket = ball({ kind: "bowled", out: "A. Rao" });

function fakeSql(rows: object[]) {
  const deleted: unknown[] = [];
  const sql = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    if (strings[0]!.startsWith("delete")) deleted.push(values[0]);
    return rows;
  });
  return { sql: sql as unknown as Sql, calls: sql, deleted };
}
const row = (endpoint: string) => ({ endpoint, p256dh: "k", auth: "a" });

describe("wicket notifications", () => {
  it("says who is out and the score", () => {
    expect(wicketMessage(wicket)).toEqual({ title: "Wicket! A. Rao is out", body: "31 for 2 after 4.2 overs. Bowled by R. Khan." });
    expect(wicketMessage(ball(null))).toBeNull();
  });

  it("asks the database nothing when no wicket fell", async () => {
    const db = fakeSql([]);
    await pushWicket(db.sql, ball(null), vi.fn(), () => {});
    expect(db.calls).not.toHaveBeenCalled();
  });

  it("sends to everyone and drops only addresses the push service says are gone", async () => {
    const db = fakeSql([row("ok"), row("gone"), row("busy")]);
    const send = vi.fn(async (s: { endpoint: string }) => {
      if (s.endpoint === "gone") throw Object.assign(new Error("gone"), { statusCode: 410 });
      if (s.endpoint === "busy") throw Object.assign(new Error("busy"), { statusCode: 500 });
    });
    const log = vi.fn();
    await pushWicket(db.sql, wicket, send, log);
    expect(send).toHaveBeenCalledTimes(3);
    expect(db.deleted).toEqual(["gone"]);
    expect(log).toHaveBeenCalledWith("demo: 2 of 3 wicket notifications failed");
  });

  it("never throws into the ball loop", async () => {
    const sql = (async () => { throw new Error("database down"); }) as unknown as Sql;
    await expect(pushWicket(sql, wicket, vi.fn(), () => {})).resolves.toBeUndefined();
  });

  it("stays off without keys", () => {
    expect(vapidFrom({})).toBeNull();
  });
});
