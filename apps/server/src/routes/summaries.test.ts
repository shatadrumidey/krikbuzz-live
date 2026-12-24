import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { describeHighlights, pickHighlights, summarySeed } from "@krikbuzz/commentary";
import { DEFAULT_TEAMS, playMatch } from "@krikbuzz/engine";
import type { Ball } from "@krikbuzz/shared";
import type { Live } from "../realtime/live.js";
import { matchRoutes } from "./matches.js";

const all = playMatch(DEFAULT_TEAMS, 21).map((b, i) => ({ type: "ball", matchId: "demo", seq: i + 1, runId: 7, bowledAt: new Date(1_800_000_000_000 + i * 2500).toISOString(), ...b }) as Ball);
const live = (balls: Ball[]) => ({ feeds: new Map([["demo", { matchId: "demo", currentRunBalls: () => balls, latestSeq: balls.length, latestRunId: 7 }]]) }) as unknown as Live;

async function fetchSummaries(balls: Ball[]) {
  const app = Fastify();
  await app.register(matchRoutes, { live: live(balls) });
  const res = await app.inject({ method: "GET", url: "/api/matches/demo/summaries" });
  await app.close();
  return { status: res.statusCode, body: res.json() as { summaries: Array<{ innings: number; highlights: string[]; at: number; runId: number }> } };
}

describe("GET /api/matches/:id/summaries", () => {
  const firstEnd = all.findIndex((b) => b.inningsEnd);
  it("is empty before an innings ends, then shows only the finished innings, never an early one", async () => {
    expect((await fetchSummaries(all.slice(0, firstEnd))).body.summaries).toEqual([]);
    const one = await fetchSummaries(all.slice(0, firstEnd + 1 + 10));
    expect(one.body.summaries.map((s) => s.innings)).toEqual([1]);
    const both = await fetchSummaries(all);
    expect(both.body.summaries.map((s) => s.innings)).toEqual([1, 2]);
  });

  it("says exactly what the worker said: same balls, same seed, same words", async () => {
    const { body } = await fetchSummaries(all.slice(0, firstEnd + 1));
    const innings1 = all.slice(0, firstEnd + 1).filter((b) => b.innings === 1);
    expect(body.summaries[0]!.highlights).toEqual(describeHighlights(pickHighlights(innings1), summarySeed("demo", 7, 1)));
    expect(body.summaries[0]!.at).toBe(Date.parse(all[firstEnd]!.bowledAt));
  });
});
