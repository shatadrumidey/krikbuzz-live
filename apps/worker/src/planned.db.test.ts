import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Redis } from "ioredis";
import { balls, commentary, connect, lineLibrary, matchRuns, plannedBalls, plannedMatches, radioClips } from "@krikbuzz/db";
import { DATABASE_URL } from "./config.js";
import { createPlannedMatches, takePlanned, takeRepeat } from "./factory/planned.js";
import type { Ask } from "./factory/ai.js";
import { growLibrary } from "./factory/library.js";
import { writeLinesFor } from "./factory/lines.js";
import { describeHighlights, pickHighlights, summarySeed } from "@krikbuzz/commentary";
import { MatchLoop } from "./loop.js";

const { sql, db } = connect(DATABASE_URL, 4);
const up = await sql`select 1`.then(() => true, () => false);
const matchIds: string[] = [];
const plannedIds: string[] = [];
const addedTemplates: string[] = [];
const WORDS = ["brisk", "calm", "bold", "crisp", "tidy", "sharp", "lively", "smooth", "steady", "bright", "nimble", "fierce", "gentle", "clever", "swift", "rare", "deft", "grand", "plain", "keen", "warm", "cool", "fresh", "quick", "stout", "ample", "brave", "chief", "dense", "eager", "fancy", "giant", "handy", "ideal", "jolly", "known", "light", "mild", "noble", "open", "proud", "quiet", "ready", "sunny", "tough", "vivid", "wise", "young", "zesty", "airy", "broad", "clean", "daring", "easy", "fair", "good", "hardy", "just", "lucid"];

function fakeRedis(watched: boolean) {
  const published: string[] = [];
  const r = { exists: async () => (watched ? 1 : 0), publish: async (_c: string, m: string) => { published.push(m); return 1; } };
  return { redis: r as unknown as Redis, published };
}
const newLoop = (watched: boolean, only?: string[]) => {
  const matchId = `t-${randomUUID().slice(0, 8)}`;
  matchIds.push(matchId);
  const fake = fakeRedis(watched);
  return { matchId, fake, loop: new MatchLoop(matchId, db, sql, fake.redis, () => {}, { plannedOnly: only }) };
};

afterAll(async () => {
  if (up) {
    for (const m of matchIds) {
      for (const t of ["commentary", "balls", "overs", "match_runs"]) await sql`delete from ${sql(t)} where match_id = ${m}`;
    }
    if (addedTemplates.length) await sql`delete from line_library where template in ${sql(addedTemplates)}`;
    if (plannedIds.length) {
      await sql`delete from radio_clips where match_id in ${sql(plannedIds)}`;
      await sql`delete from planned_balls where match_id in ${sql(plannedIds)}`;
      await sql`delete from planned_matches where id in ${sql(plannedIds)}`;
    }
  }
  await sql.end();
});

describe.skipIf(!up)("planned matches", () => {
  it("a planned ball reaches the balls table only when it is bowled", async () => {
    const [id] = await createPlannedMatches(db, 1);
    plannedIds.push(id!);
    const planned = (await db.select().from(plannedBalls).where(eq(plannedBalls.matchId, id!)).orderBy(asc(plannedBalls.n)));
    const { matchId, loop, fake } = newLoop(true, [id!]);
    await loop.init();
    const K = 12;
    for (let k = 1; k <= K; k++) {
      await loop.bowl();
      const saved = await db.select().from(balls).where(eq(balls.matchId, matchId)).orderBy(asc(balls.seq));
      expect(saved.length).toBe(k);
      expect(saved[k - 1]!.payload).toEqual(planned[k - 1]!.payload);
    }
    const published = fake.published.map((m) => JSON.parse(m) as { type: string; seq?: number; ballSeq?: number });
    const topSeq = Math.max(...published.map((m) => m.seq ?? m.ballSeq ?? 0));
    expect(topSeq).toBe(K);
    const [run] = await db.select().from(matchRuns).where(eq(matchRuns.matchId, matchId));
    expect(run!.plannedId).toBe(id);
    expect(run!.isRepeat).toBe(0);
  });

  it("a recap goes out when its over ends and never before, only for overs with a clip, and never in a random match", async () => {
    const [id] = await createPlannedMatches(db, 1);
    plannedIds.push(id!);
    const file = `${"ab".repeat(16)}.opus`;
    await db.insert(radioClips).values([
      { matchId: id!, innings: 1, over: 1, file, durationMs: 9000, transcript: "A line.", checkResult: { ok: true } },
      { matchId: id!, innings: 1, over: 2, file: "", durationMs: 0, transcript: "", checkResult: { ok: false } },
    ]);
    const { loop, fake } = newLoop(true, [id!]);
    await loop.init();
    const seen: Array<{ type: string; over?: number; audioUrl?: string; seq?: number }> = [];
    const types = () => fake.published.map((m) => JSON.parse(m) as (typeof seen)[number]);
    let overOneLast = 0;
    for (let i = 0; i < 20; i++) {
      const b = await loop.bowl();
      if (b.over === 1 && b.overEnd) { overOneLast = b.seq; break; }
      expect(types().filter((m) => m.type === "recap"), `before the end of over 1, ball ${b.seq}`).toEqual([]);
    }
    expect(overOneLast).toBeGreaterThan(0);
    const recaps = types().filter((m) => m.type === "recap");
    expect(recaps.length).toBe(1);
    expect(recaps[0]).toMatchObject({ over: 1, audioUrl: `/audio/radio/${file}`, durationMs: 9000, transcript: "A line." });
    for (let i = 0; i < 12; i++) await loop.bowl();
    expect(types().filter((m) => m.type === "recap").length).toBe(1);

    const [unused] = await createPlannedMatches(db, 1);
    plannedIds.push(unused!);
    const random = newLoop(false, [unused!]);
    await random.loop.init();
    for (let i = 0; i < 14; i++) await random.loop.bowl();
    expect(random.fake.published.map((m) => JSON.parse(m).type)).not.toContain("recap");
  }, 60_000);

  it("the innings summary goes out once, when the innings ends, with only what the balls hold", async () => {
    const [id] = await createPlannedMatches(db, 1);
    plannedIds.push(id!);
    const showFile = `${"cd".repeat(16)}.opus`;
    await db.insert(radioClips).values({ matchId: id!, innings: 1, over: 0, file: showFile, durationMs: 90_000, transcript: "The show.", checkResult: { ok: true } });
    const { matchId, loop, fake } = newLoop(true, [id!]);
    await loop.init();
    const plan = await db.select().from(plannedBalls).where(eq(plannedBalls.matchId, id!)).orderBy(asc(plannedBalls.n));
    const firstInnings = plan.filter((p) => (p.payload as { innings: number }).innings === 1).length;
    const events = () => fake.published.map((m) => JSON.parse(m) as { type: string; runId?: number; innings?: number; highlights?: string[]; at?: number });
    for (let i = 0; i < firstInnings - 1; i++) await loop.bowl();
    expect(events().filter((e) => e.type === "summary")).toEqual([]);
    const last = await loop.bowl();
    expect(last.inningsEnd).toBe(true);
    const summaries = events().filter((e) => e.type === "summary");
    expect(summaries.length).toBe(1);
    const saved = (await db.select().from(balls).where(and(eq(balls.matchId, matchId), eq(balls.innings, 1))).orderBy(asc(balls.seq))).map((b) => b.payload as never);
    const expected = describeHighlights(pickHighlights(saved), summarySeed(matchId, last.runId, 1));
    expect(summaries[0]).toMatchObject({ runId: last.runId, innings: 1, highlights: expected, at: Date.parse(last.bowledAt) });
    const shows = events().filter((e) => e.type === "recap" && (e as { over?: number }).over === 0);
    expect(shows.length).toBe(1);
    expect(shows[0]).toMatchObject({ innings: 1, audioUrl: `/audio/radio/${showFile}`, durationMs: 90_000, transcript: "The show.", at: Date.parse(last.bowledAt) });
    expect(expected.length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < 20; i++) await loop.bowl();
    expect(events().filter((e) => e.type === "summary").length).toBe(1);
  }, 60_000);

  it("plays two matches and a repeat in full, each ball equal to the plan, a line on every ball, repeats marked", async () => {
    const ids = await createPlannedMatches(db, 2);
    plannedIds.push(...ids);
    const { matchId, loop } = newLoop(true, ids);
    await loop.init();
    const total = new Map<string, number>();
    for (const id of ids) total.set(id, (await db.select().from(plannedBalls).where(eq(plannedBalls.matchId, id))).length);
    const needed = [...total.values()].reduce((a, b) => a + b, 0) + [...total.values()][0]! + 5;
    for (let i = 0; i < needed; i++) await loop.bowl();

    const runs = await db.select().from(matchRuns).where(eq(matchRuns.matchId, matchId)).orderBy(asc(matchRuns.runId));
    const done = runs.filter((r) => r.status === "done");
    expect(done.length).toBeGreaterThanOrEqual(2);
    expect(done.slice(0, 2).map((r) => r.isRepeat)).toEqual([0, 0]);
    expect(new Set(done.slice(0, 2).map((r) => r.plannedId)).size).toBe(2);
    const third = runs[2]!;
    expect(third.isRepeat).toBe(1);
    expect(ids).toContain(third.plannedId);

    for (const run of done.slice(0, 2)) {
      const saved = await db.select().from(balls).where(and(eq(balls.matchId, matchId), eq(balls.runId, run.runId))).orderBy(asc(balls.seq));
      const plan = await db.select().from(plannedBalls).where(eq(plannedBalls.matchId, run.plannedId!)).orderBy(asc(plannedBalls.n));
      expect(saved.map((b) => b.payload)).toEqual(plan.map((p) => p.payload));
    }
    const count = async (q: Promise<unknown>) => Number(((await q) as Array<{ n: number }>)[0]?.n);
    const lines = await count(sql`select count(*)::int as n from commentary where match_id = ${matchId}`);
    const ballCount = await count(sql`select count(*)::int as n from balls where match_id = ${matchId}`);
    expect(lines).toBe(ballCount);
    expect(await count(sql`select count(*)::int as n from commentary where match_id = ${matchId} and length(text) < 6`)).toBe(0);
  }, 120_000);

  it("with nobody watching, or a fresh request, the match is random and two random matches differ", async () => {
    const ids = await createPlannedMatches(db, 1);
    plannedIds.push(...ids);
    const a = newLoop(false, ids);
    const b = newLoop(false, ids);
    await a.loop.init();
    await b.loop.init();
    for (let i = 0; i < 40; i++) { await a.loop.bowl(); await b.loop.bowl(); }
    const [runA] = await db.select().from(matchRuns).where(eq(matchRuns.matchId, a.matchId));
    expect(runA!.plannedId).toBeNull();
    const rows = async (m: string) => (await db.select({ p: balls.payload }).from(balls).where(eq(balls.matchId, m)).orderBy(asc(balls.seq))).map((r) => r.p);
    expect(await rows(a.matchId)).not.toEqual(await rows(b.matchId));
    const used = await db.select().from(plannedMatches).where(inArray(plannedMatches.id, ids));
    expect(used[0]!.status).toBe("unused");
  });

  it("with nobody watching, a match already used is replayed for its voice and no fresh one is spent", async () => {
    const ids = await createPlannedMatches(db, 2);
    plannedIds.push(...ids);
    const clip = { innings: 1, over: 1, durationMs: 9000, transcript: "x", checkResult: {}, file: "a".repeat(32) + ".opus" };
    await db.insert(radioClips).values(ids.map((matchId) => ({ ...clip, matchId })));
    expect(await db.transaction((tx) => takeRepeat(tx, ids))).toBeNull();
    const fresh = await db.transaction((tx) => takePlanned(tx, ids));
    const again = await db.transaction((tx) => takeRepeat(tx, ids));
    expect(again!.id).toBe(fresh!.id);
    expect(again!.isRepeat).toBe(true);
    const rows = await db.select().from(plannedMatches).where(inArray(plannedMatches.id, ids));
    expect(rows.filter((r) => r.status === "unused")).toHaveLength(1);
  });

  it("a planned match with a radio clip is taken before the ones without, and an empty clip does not count", async () => {
    const ids = await createPlannedMatches(db, 3);
    plannedIds.push(...ids);
    const clip = { innings: 1, over: 1, durationMs: 9000, transcript: "x", checkResult: {} };
    await db.insert(radioClips).values([{ ...clip, matchId: ids[0]!, file: "" }, { ...clip, matchId: ids[1]!, file: "f".repeat(32) + ".opus" }]);
    for (let i = 0; i < 6; i++) {
      await db.update(plannedMatches).set({ status: "unused" }).where(inArray(plannedMatches.id, ids));
      const took = await db.transaction((tx) => takePlanned(tx, ids));
      expect(took!.id).toBe(ids[1]);
    }
  });

  it("AI lines: written per four overs, saved, resumable; bad lines fall back; no answer is left for tomorrow", async () => {
    const [id] = await createPlannedMatches(db, 1);
    plannedIds.push(id!);
    let calls = 0;
    const good: Ask = async (_s, user, schema) => {
      calls++;
      const { balls: asked } = JSON.parse(user) as { balls: Array<{ n: number }> };
      return schema.parse({ lines: asked.map((b) => ({ n: b.n, line: `{batter} faces {bowler} ${WORDS[b.n % WORDS.length]} ${WORDS[(b.n + 13) % WORDS.length]}.` })) });
    };
    const first = await writeLinesFor({ db, ask: good, matchId: id!, log: () => {} });
    expect(first.calls).toBeGreaterThanOrEqual(8);
    expect(first.calls).toBeLessThanOrEqual(12);
    const length = async (m: string) => (await db.select().from(plannedBalls).where(eq(plannedBalls.matchId, m))).length;
    expect(first.written).toBe(await length(id!));
    const again = await writeLinesFor({ db, ask: good, matchId: id!, log: () => {} });
    expect(again.calls).toBe(0);
    expect(calls).toBe(first.calls);

    const [id2] = await createPlannedMatches(db, 1);
    plannedIds.push(id2!);
    const bad: Ask = async (_s, user, schema) => {
      const { balls: asked } = JSON.parse(user) as { balls: Array<{ n: number }> };
      return schema.parse({ lines: asked.map((b) => ({ n: b.n, line: "Made 50 runs for Atkins" })) });
    };
    const badRun = await writeLinesFor({ db, ask: bad, matchId: id2!, log: () => {} });
    expect(badRun.written).toBe(0);
    expect(badRun.fellBack).toBe(await length(id2!));

    const [id3] = await createPlannedMatches(db, 1);
    plannedIds.push(id3!);
    const none: Ask = async () => null;
    const noneRun = await writeLinesFor({ db, ask: none, matchId: id3!, log: () => {} });
    expect(noneRun.stoppedEarly).toBe(true);
    const left = await db.select().from(plannedBalls).where(and(eq(plannedBalls.matchId, id3!)));
    expect(left.every((r) => r.line === null)).toBe(true);

    // a played match uses the AI line when it fits and a library line for the rest
    const { matchId, loop } = newLoop(true, [id!]);
    await loop.init();
    for (let i = 0; i < 6; i++) await loop.bowl();
    const rows = await db.select().from(commentary).where(eq(commentary.matchId, matchId)).orderBy(asc(commentary.ballSeq));
    expect(rows.every((r) => r.source === "planned")).toBe(true);
    expect(rows.every((r) => !/[{}]/.test(r.text) && / faces /.test(r.text))).toBe(true);
  }, 120_000);

  it("library growth keeps only checked lines and stops when the AI gives no answer", async () => {
    // shot pools: the committed library holds general pools only, so these are empty
    const pool = "dot.defence.death";
    const ask: Ask = async (_s, _u, schema) => schema.parse({
      sets: [{ n: 1, lines: [
        ...WORDS.slice(0, 12).map((w, i) => `${w} effort from {bowler}, ${WORDS[i + 20]} watching.`),
        "Made 50 runs", "{batter} drives to cover.", "Atkins is bowling.",
      ] }],
    });
    const stats = await growLibrary({ db, ask, keys: [pool], log: () => {} });
    expect(stats.added).toBe(12);
    expect(stats.rejected).toBe(3);
    const rows = await db.select().from(lineLibrary).where(eq(lineLibrary.situation, pool));
    addedTemplates.push(...rows.map((r) => r.template));
    const empty = ["one", "two", "four"].flatMap((r) => ["cut", "pull", "sweep", "flick"].map((s) => `${r}.${s}.death`));
    const none = await growLibrary({ db, ask: async () => null, keys: empty, log: () => {}, pauseMs: 0 });
    expect(none.stoppedEarly).toBe(true);
    expect(none.calls).toBe(3);
    const again = await growLibrary({ db, ask, keys: [pool], log: () => {} });
    expect(again.calls).toBe(0);
  });
});
