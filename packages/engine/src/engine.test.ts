import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEFAULT_TEAMS, newMatch, nextBall, play, playMatch, replay, scorecard } from "./index.js";
import type { Delivery, State } from "./index.js";

const base: Delivery = {
  bowler: "H. Warren", runsBat: 0, extras: 0, extraType: null, wicket: null,
  shot: "defended", zone: "bowler", speedKph: 130,
};
const d = (o: Partial<Delivery>): Delivery => ({ ...base, ...o });
const start = (): State => newMatch(DEFAULT_TEAMS, 1);
const batter = (s: State) => s.teams[s.inn.battingTeam].players;

describe("tricky cases from the plan", () => {
  it("wide: 1 to team, 0 to batter, not legal, strike stays", () => {
    const { ball, state } = play(start(), d({ extras: 1, extraType: "wide", shot: "left_alone", zone: "none" }));
    expect(ball.score.runs).toBe(1);
    expect(ball.legal).toBe(false);
    expect(state.inn.legalBalls).toBe(0);
    expect(state.inn.striker).toBe(0);
    const card = scorecard([ball]);
    expect(card.innings[0]!.batters[0]!.runs).toBe(0);
    expect(card.innings[0]!.batters[0]!.balls).toBe(0);
  });

  it("no-ball hit for four: 5 to team, 4 to batter, not legal, strike stays, free hit next", () => {
    const { ball, state } = play(start(), d({ runsBat: 4, extras: 1, extraType: "noball", shot: "cover_drive", zone: "cover" }));
    expect(ball.score.runs).toBe(5);
    expect(ball.legal).toBe(false);
    expect(state.inn.striker).toBe(0);
    expect(state.inn.freeHit).toBe(true);
    const row = scorecard([ball]).innings[0]!.batters[0]!;
    expect(row.runs).toBe(4);
    expect(row.balls).toBe(1);
  });

  it("single off the last ball of an over: strike changes twice, so it stays", () => {
    let s = start();
    for (let i = 0; i < 5; i++) s = play(s, d({})).state;
    const { ball, state } = play(s, d({ runsBat: 1, shot: "glance", zone: "fine_leg" }));
    expect(ball.legal).toBe(true);
    expect(ball.overEnd).toBe(true);
    expect(ball.score.runs).toBe(1);
    expect(state.inn.striker).toBe(0);
    expect(state.inn.nonStriker).toBe(1);
  });

  it("two leg byes: 2 to team, 0 to batter, legal, strike stays", () => {
    const { ball, state } = play(start(), d({ extras: 2, extraType: "legbye", shot: "missed", zone: "fine_leg" }));
    expect(ball.score.runs).toBe(2);
    expect(ball.legal).toBe(true);
    expect(state.inn.striker).toBe(0);
    expect(scorecard([ball]).innings[0]!.batters[0]!.runs).toBe(0);
  });

  it("run out going for a second run: 1 to team and batter, legal, strike depends on who is out", () => {
    const names = batter(start());
    const a = play(start(), d({ runsBat: 1, wicket: { kind: "runout", out: names[0]! }, shot: "glance", zone: "square_leg" }));
    expect(a.ball.legal).toBe(true);
    expect(a.ball.score.runs).toBe(1);
    expect(a.state.inn.striker).toBe(1);
    expect(a.state.inn.nonStriker).toBe(2);
    const b = play(start(), d({ runsBat: 1, wicket: { kind: "runout", out: names[1]! }, shot: "glance", zone: "square_leg" }));
    expect(b.state.inn.striker).toBe(2);
    expect(b.state.inn.nonStriker).toBe(0);
    const card = scorecard([a.ball]).innings[0]!;
    expect(card.bowlers[0]!.wickets).toBe(0);
  });
});

describe("rules", () => {
  it("a wicket on a free hit can only be a run out", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const balls = playMatch(DEFAULT_TEAMS, seed);
      balls.forEach((b, i) => {
        if (i > 0 && balls[i - 1]!.extraType === "noball" && b.wicket) expect(b.wicket.kind).toBe("runout");
      });
    }
  });

  it("all out ends the innings and starts the chase with target = score + 1", () => {
    let s = start();
    let last = nextBall(s);
    for (let i = 0; i < 2000 && s.innings === 1; i++) {
      last = nextBall(s);
      s = last.state;
    }
    expect(last.ball.inningsEnd).toBe(true);
    expect(last.ball.overEnd).toBe(true);
    expect(s.innings).toBe(2);
    expect(s.target).toBe(last.ball.score.runs + 1);
  });

  it("the chase stops as soon as the target is passed", () => {
    let found = 0;
    for (let seed = 1; seed <= 200 && found < 5; seed++) {
      const balls = playMatch(DEFAULT_TEAMS, seed);
      const last = balls[balls.length - 1]!;
      expect(last.runEnd).toBe(true);
      const second = balls.filter((b) => b.innings === 2);
      const target = second[0]!.score.target!;
      const before = second[second.length - 2];
      if (last.score.runs >= target) {
        found++;
        if (before) expect(before.score.runs).toBeLessThan(target);
      }
    }
    expect(found).toBeGreaterThan(0);
  });

  it("a shot never contradicts the result", () => {
    for (let seed = 1; seed <= 40; seed++) {
      for (const b of playMatch(DEFAULT_TEAMS, seed)) {
        if (b.runsBat >= 4) expect(["defended", "left_alone", "missed"]).not.toContain(b.shot);
        if (b.extraType === "wide") expect(b.shot).toBe("left_alone");
      }
    }
  });
});

// pnpm check runs 200 matches to stay fast; pnpm test:full (and CI) runs all 1,000.
const MATCHES = process.env.FULL_MATCHES === "1" ? 1000 : 200;
describe(`properties over ${MATCHES} random matches`, () => {
  it("every match adds up, obeys bowling limits and replays exactly", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 2_000_000_000 }), (seed) => {
        const balls = playMatch(DEFAULT_TEAMS, seed);
        const card = scorecard(balls.map((b) => ({ ...b, runId: 1 })));
        for (const inn of card.innings) {
          const batterRuns = inn.batters.reduce((n, b) => n + b.runs, 0);
          expect(batterRuns + inn.extras.total).toBe(inn.total);
          const bowlerWickets = inn.bowlers.reduce((n, b) => n + b.wickets, 0);
          const runOuts = balls.filter((b) => b.innings === inn.innings && b.wicket?.kind === "runout").length;
          expect(bowlerWickets + runOuts).toBe(inn.wickets);
          expect(inn.legalBalls).toBeLessThanOrEqual(120);
          for (const bw of inn.bowlers) expect(bw.balls).toBeLessThanOrEqual(24);
          const overs = balls.filter((b) => b.innings === inn.innings && b.ballInOver === 1);
          for (let i = 1; i < overs.length; i++) expect(overs[i]!.bowler).not.toBe(overs[i - 1]!.bowler);
        }
        const rebuilt = replay(balls, DEFAULT_TEAMS, 99);
        let s = newMatch(DEFAULT_TEAMS, seed);
        for (const b of balls) s = play(s, b).state;
        expect({ ...rebuilt, rng: 0 }).toEqual({ ...s, rng: 0 });
        expect(playMatch(DEFAULT_TEAMS, seed)).toEqual(balls);
        return true;
      }),
      { numRuns: MATCHES },
    );
  }, 60_000);

  it("T20 numbers look like T20", () => {
    let total = 0, wk = 0, n = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const first = playMatch(DEFAULT_TEAMS, seed).filter((b) => b.innings === 1);
      total += first[first.length - 1]!.score.runs;
      wk += first[first.length - 1]!.score.wickets;
      n++;
    }
    expect(total / n).toBeGreaterThan(135);
    expect(total / n).toBeLessThan(185);
    expect(wk / n).toBeGreaterThan(4);
    expect(wk / n).toBeLessThan(8.5);
  });
});
