import { randomInt } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { and, asc, desc, eq, sql as dsql } from "drizzle-orm";
import type { Ball } from "@krikbuzz/shared";
import { DEFAULT_TEAMS, type EngineBall, type State, newMatch, nextBall, play, replay } from "@krikbuzz/engine";
import { type Db, balls as ballsTable, commentary, lineLibrary, matchRuns, overs, radioClips, scoringStatements, topLeaders } from "@krikbuzz/db";
import { bucketOf } from "@krikbuzz/shared";
import { LinePicker, type Library, buildLibrary, fill, situationOf, slotValues, describeHighlights, pickHighlights, summarySeed } from "@krikbuzz/commentary";
import type { Sql } from "postgres";
import type { Redis } from "ioredis";
import { BALL_INTERVAL_MS } from "./config.js";
import { type PlannedRun, loadPlannedBalls, takePlanned, takeRepeat, toDelivery } from "./factory/planned.js";

export const channel = (matchId: string) => `match:${matchId}`;
export const watchedKey = (matchId: string) => `watched:${matchId}`;
export const eventsChannel = (matchId: string) => `events:${matchId}`;
const randomSeed = () => randomInt(1, 2_000_000_000);
const RADIO_URL_PREFIX = "/audio/radio/";


type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** The over that opens when `ball` locks its own over. */
export function overToOpen(ball: Pick<Ball, "innings" | "over">): { innings: 1 | 2; over: number } | null {
  if (ball.over < 20) return { innings: ball.innings, over: ball.over + 1 };
  return ball.innings === 1 ? { innings: 2, over: 1 } : null;
}

export class MatchLoop {
  private state!: State;
  private runId = 0;
  private seq = 0;
  private stopped = false;
  private startedAt = Date.now();
  private runBalls: EngineBall[] = [];
  private planned: PlannedRun | null = null;
  private picker = new LinePicker(buildLibrary(DEFAULT_TEAMS));

  constructor(
    private matchId: string,
    private db: Db,
    private sql: Sql,
    private redis: Redis,
    private log: (msg: string) => void,
    private opts: { maxMs?: number; plannedOnly?: string[]; onBall?: (ball: Ball) => void } = {},
  ) {}

  stop() { this.stopped = true; }

  /** Rebuild from the saved balls of the live run, or begin a new run. */
  async init(): Promise<void> {
    await this.loadLines();
    const [last] = await this.db.select({ seq: ballsTable.seq }).from(ballsTable)
      .where(eq(ballsTable.matchId, this.matchId)).orderBy(desc(ballsTable.seq)).limit(1);
    this.seq = last?.seq ?? 0;
    const [live] = await this.db.select().from(matchRuns)
      .where(and(eq(matchRuns.matchId, this.matchId), eq(matchRuns.status, "live")))
      .orderBy(desc(matchRuns.runId)).limit(1);
    if (live) {
      const rows = await this.db.select({ payload: ballsTable.payload }).from(ballsTable)
        .where(and(eq(ballsTable.matchId, this.matchId), eq(ballsTable.runId, live.runId)))
        .orderBy(asc(ballsTable.seq));
      this.runId = live.runId;
      this.planned = live.plannedId ? { id: live.plannedId, seed: 0, isRepeat: live.isRepeat > 0, balls: await loadPlannedBalls(this.db, live.plannedId) } : null;
      const engineBalls = rows.map((r) => r.payload as EngineBall);
      this.runBalls = engineBalls;
      this.state = engineBalls.length
        ? replay(engineBalls, DEFAULT_TEAMS, randomSeed())
        : newMatch(DEFAULT_TEAMS, randomSeed());
      this.log(`${this.matchId}: resumed run ${this.runId} with ${rows.length} balls`);
      if (this.state.done) await this.db.transaction((tx) => this.beginRun(tx));
      return;
    }
    await this.db.transaction((tx) => this.beginRun(tx));
  }

  /** A planned match is only worth spending when someone has had the page open in the last five minutes. */
  private async somebodyWatched(): Promise<boolean> {
    try { return (await this.redis.exists(watchedKey(this.matchId))) > 0; } catch { return false; }
  }

  /** Extra lines added by the line-library script. The built-in lines always work without them. */
  private async loadLines(): Promise<void> {
    try {
      const rows = await this.db.select({ situation: lineLibrary.situation, template: lineLibrary.template }).from(lineLibrary);
      const extra: Library = {};
      for (const r of rows) (extra[r.situation] ??= []).push(r.template);
      this.picker = new LinePicker(buildLibrary(DEFAULT_TEAMS, extra));
    } catch (err) {
      this.log(`${this.matchId}: could not read extra lines: ${(err as Error).message}`);
    }
  }

  /** Start the next run: activate a pending one (admin asked for fresh) or create one. */
  private async beginRun(tx: Tx): Promise<void> {
    const [pending] = await tx.select().from(matchRuns)
      .where(and(eq(matchRuns.matchId, this.matchId), eq(matchRuns.status, "pending")))
      .orderBy(asc(matchRuns.runId)).limit(1);
    let runId: number;
    const mayBePlanned = !pending && (this.matchId === "demo" || this.opts.plannedOnly !== undefined);
    const planned = !mayBePlanned ? null
      : (await this.somebodyWatched()) ? await takePlanned(tx, this.opts.plannedOnly) : await takeRepeat(tx, this.opts.plannedOnly);
    if (pending) {
      runId = pending.runId;
      await tx.update(matchRuns).set({ status: "live", startedAt: new Date() })
        .where(and(eq(matchRuns.matchId, this.matchId), eq(matchRuns.runId, runId)));
    } else {
      const [max] = await tx.select({ m: dsql<number>`coalesce(max(${matchRuns.runId}), 0)` }).from(matchRuns)
        .where(eq(matchRuns.matchId, this.matchId));
      runId = (max?.m ?? 0) + 1;
      await tx.insert(matchRuns).values({
        matchId: this.matchId, runId, status: "live", isRepeat: planned?.isRepeat ? 1 : 0, plannedId: planned?.id ?? null,
      });
    }
    await tx.insert(overs).values({ matchId: this.matchId, runId, innings: 1, over: 1, status: "open" })
      .onConflictDoNothing();
    this.runId = runId;
    this.planned = planned;
    this.state = newMatch(DEFAULT_TEAMS, planned ? planned.seed : randomSeed());
    this.runBalls = [];
    this.log(`${this.matchId}: run ${runId} begins${planned ? (planned.isRepeat ? " (planned, repeat)" : " (planned)") : ""}`);
  }

  private async closeRunEarly(tx: Tx): Promise<void> {
    await tx.update(matchRuns).set({ status: "done" })
      .where(and(eq(matchRuns.matchId, this.matchId), eq(matchRuns.runId, this.runId)));
    await this.scoreLocked(tx, true);
    await tx.update(overs).set({ status: "void" }).where(and(
      eq(overs.matchId, this.matchId), eq(overs.runId, this.runId), eq(overs.status, "open")));
  }

  private async scoreLocked(tx: Tx, force = false): Promise<void> {
    for (const statement of scoringStatements(this.matchId, this.runId, { force })) await tx.execute(statement);
  }

  /** True when an admin asked for a fresh run while this one is live. */
  private async freshRequested(): Promise<boolean> {
    const [p] = await this.db.select({ r: matchRuns.runId }).from(matchRuns)
      .where(and(eq(matchRuns.matchId, this.matchId), eq(matchRuns.status, "pending"))).limit(1);
    return Boolean(p);
  }

  /** The AI-written line for this exact ball if there is one that fits, otherwise a library line. Never fails. */
  private lineFor(ball: EngineBall, template: string): { text: string; source: "planned" | "library" } {
    if (template) {
      const text = fill(template, slotValues(ball, situationOf(ball, this.runBalls)));
      if (text) return { text, source: "planned" };
    }
    return { text: this.picker.pick(ball, this.runBalls).text, source: "library" };
  }

  /** One ball: save, then publish. Returns the saved ball. */
  async bowl(): Promise<Ball> {
    if (await this.freshRequested()) {
      await this.db.transaction(async (tx) => {
        await this.closeRunEarly(tx);
        await this.beginRun(tx);
      });
    }
    const plannedBall = this.planned?.balls[this.runBalls.length];
    const { ball: engineBall, state } = plannedBall ? play(this.state, toDelivery(plannedBall.payload)) : nextBall(this.state);
    if (plannedBall && !isDeepStrictEqual(engineBall, plannedBall.payload)) {
      this.log(`${this.matchId}: planned ball ${this.runBalls.length + 1} differs from the engine; using the engine's`);
    }
    const seq = this.seq + 1;
    const ball: Ball = {
      type: "ball", matchId: this.matchId, seq, runId: this.runId, ...engineBall, bowledAt: new Date().toISOString(),
    };
    const line = this.lineFor(engineBall, plannedBall?.line ?? "");
    let nextRunState: State | null = null;
    const scoredRunId = this.runId;
    const scoredPlannedId = this.planned?.id ?? null;
    const ballsAfter = [...this.runBalls, engineBall];
    await this.db.transaction(async (tx) => {
      await tx.insert(ballsTable).values({
        matchId: this.matchId, seq, runId: this.runId, innings: ball.innings, over: ball.over,
        payload: engineBall, bowledAt: new Date(ball.bowledAt),
      });
      await tx.insert(commentary).values({ matchId: this.matchId, ballSeq: seq, text: line.text, source: line.source });
      if (ball.ballInOver === 1) {
        await tx.update(overs).set({ status: "locked" }).where(and(
          eq(overs.matchId, this.matchId), eq(overs.runId, this.runId), eq(overs.innings, ball.innings),
          eq(overs.over, ball.over), eq(overs.status, "open")));
        const next = overToOpen(ball);
        if (next) {
          await tx.insert(overs).values({ matchId: this.matchId, runId: this.runId, ...next, status: "open" })
            .onConflictDoNothing();
        }
      }
      if (ball.inningsEnd && ball.innings === 1) {
        await tx.insert(overs).values({ matchId: this.matchId, runId: this.runId, innings: 2, over: 1, status: "open" })
          .onConflictDoNothing();
        await tx.update(overs).set({ status: "void" }).where(and(
          eq(overs.matchId, this.matchId), eq(overs.runId, this.runId), eq(overs.innings, 1), eq(overs.status, "open")));
      }
      if (ball.overEnd) await this.scoreLocked(tx);
      if (ball.runEnd) {
        await tx.update(overs).set({ status: "void" }).where(and(
          eq(overs.matchId, this.matchId), eq(overs.runId, this.runId), eq(overs.status, "open")));
        await tx.update(matchRuns).set({ status: "done" })
          .where(and(eq(matchRuns.matchId, this.matchId), eq(matchRuns.runId, this.runId)));
        this.state = state;
        await this.beginRun(tx);
        nextRunState = this.state;
      }
    });
    this.seq = seq;
    if (!nextRunState) { this.state = state; this.runBalls.push(engineBall); }
    // The ball is already saved. If Redis is down the servers find it in Postgres within seconds.
    const publish = (ch: string, body: unknown) => this.redis.publish(ch, JSON.stringify(body)).catch((err: Error) => {
      this.log(`${this.matchId}: redis publish failed (${err.message}); servers will read it from Postgres`);
    });
    await publish(channel(this.matchId), ball);
    this.opts.onBall?.(ball); // not awaited: whatever it does, the next ball is on time
    await publish(eventsChannel(this.matchId), { type: "commentary", ballSeq: seq, text: line.text, at: Date.parse(ball.bowledAt) });
    if (ball.overEnd) await this.announceOver(ball, scoredRunId);
    if (scoredPlannedId && (ball.overEnd || ball.inningsEnd)) await this.announceRecap(ball, scoredRunId, scoredPlannedId);
    if (ball.inningsEnd) await this.announceSummary(ball, scoredRunId, ballsAfter);
    return ball;
  }

  /** After an over is scored: tell every fan the result, then the leaderboard. Never blocks the next ball. */
  private async announceOver(ball: Ball, runId: number): Promise<void> {
    try {
      const [row] = await this.db.select({ runs: overs.runs }).from(overs).where(and(
        eq(overs.matchId, this.matchId), eq(overs.runId, runId), eq(overs.innings, ball.innings), eq(overs.over, ball.over)));
      if (!row || row.runs === null) return;
      const result = { type: "over_result", runId, innings: ball.innings, over: ball.over, runs: row.runs, bucket: bucketOf(row.runs), at: Date.parse(ball.bowledAt) };
      await this.redis.publish(eventsChannel(this.matchId), JSON.stringify(result));
      const leaders = await topLeaders(this.sql, this.matchId, "all", 10);
      await this.redis.publish(eventsChannel(this.matchId), JSON.stringify({ type: "leaderboard", leaders, at: Date.parse(ball.bowledAt) }));
    } catch (err) {
      this.log(`${this.matchId}: could not announce over: ${(err as Error).message}`);
    }
  }

  /** When an innings ends: three plain-rule highlights in pre-written sentences. No AI, so nothing here can be slow or wrong. */
  private async announceSummary(ball: Ball, runId: number, runBalls: ReadonlyArray<EngineBall>): Promise<void> {
    try {
      const highlights = describeHighlights(pickHighlights(runBalls.filter((b) => b.innings === ball.innings)), summarySeed(this.matchId, runId, ball.innings));
      if (!highlights.length) return;
      await this.redis.publish(eventsChannel(this.matchId), JSON.stringify({ type: "summary", runId, innings: ball.innings, highlights, at: Date.parse(ball.bowledAt) }));
    } catch (err) {
      this.log(`${this.matchId}: could not send summary: ${(err as Error).message}`);
    }
  }

  /**
   * The radio clip for an over of a planned match, sent only now that the over is over. When the innings ends, its
   * 90-second show goes too, as a recap with over 0. Random matches have none.
   */
  private async announceRecap(ball: Ball, runId: number, plannedId: string): Promise<void> {
    try {
      const wanted = [...(ball.overEnd || ball.inningsEnd ? [ball.over] : []), ...(ball.inningsEnd ? [0] : [])];
      for (const over of wanted) {
        const [clip] = await this.db.select().from(radioClips).where(and(
          eq(radioClips.matchId, plannedId), eq(radioClips.innings, ball.innings), eq(radioClips.over, over)));
        if (!clip || !clip.file) continue;
        const recap = { type: "recap", runId, innings: ball.innings, over, audioUrl: `${RADIO_URL_PREFIX}${clip.file}`, durationMs: clip.durationMs, transcript: clip.transcript, at: Date.parse(ball.bowledAt) };
        await this.redis.publish(eventsChannel(this.matchId), JSON.stringify(recap));
      }
    } catch (err) {
      this.log(`${this.matchId}: could not send recap: ${(err as Error).message}`);
    }
  }

  /** Bowl every BALL_INTERVAL_MS measured from the plan, so delays never add up. One ball at a time. */
  async run(): Promise<void> {
    let planned = Date.now();
    while (!this.stopped) {
      if (this.opts.maxMs && Date.now() - this.startedAt > this.opts.maxMs) {
        await this.db.transaction((tx) => this.closeRunEarly(tx));
        this.log(`${this.matchId}: stopped after ${this.opts.maxMs} ms`);
        return;
      }
      const wait = planned - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      if (this.stopped) return;
      try {
        await this.bowl();
      } catch (err) {
        this.log(`${this.matchId}: bowl failed: ${(err as Error).message}; rebuilding from saved balls`);
        await new Promise((r) => setTimeout(r, 500));
        try { await this.init(); } catch { /* try again next tick */ }
      }
      planned += BALL_INTERVAL_MS;
      if (planned < Date.now() - BALL_INTERVAL_MS) planned = Date.now();
    }
  }
}

