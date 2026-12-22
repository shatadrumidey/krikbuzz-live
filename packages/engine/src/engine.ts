import type { Shot, Zone } from "@krikbuzz/shared";
import outcomes from "./outcomes.json" with { type: "json" };
import { Rng, seedToState } from "./rng.js";
import {
  type Delivery, type EngineBall, type InningsState, MAX_BALLS, MAX_BOWLER_OVERS, OVERS, type State, type Teams,
} from "./types.js";

const BOUNDARIES = [4, 6];
const WICKETKEEPER = 3;

function freshInnings(battingTeam: 0 | 1): InningsState {
  return {
    battingTeam, runs: 0, wickets: 0, legalBalls: 0, legalInOver: 0, deliveriesInOver: 0,
    striker: 0, nonStriker: 1, nextBatter: 2, bowler: null, lastOverBowler: null,
    bowlerOvers: new Array(11).fill(0), freeHit: false,
  };
}

export function newMatchWith(teams: Teams, firstBatting: 0 | 1, rng: number): State {
  return { teams, innings: 1, inn: freshInnings(firstBatting), target: null, done: false, rng };
}

export function newMatch(teams: Teams, seed: number): State {
  const rng = new Rng(seedToState(seed));
  const first = rng.int(2) as 0 | 1;
  return newMatchWith(teams, first, rng.state);
}

/** Runs the batters physically ran, which decides whether they cross. */
function runsRun(d: Delivery): number {
  if (d.extraType === "wide") return d.extras >= 5 ? 0 : d.extras - 1;
  if (d.extraType === "bye" || d.extraType === "legbye") return d.extras >= 4 ? 0 : d.extras;
  return BOUNDARIES.includes(d.runsBat) ? 0 : d.runsBat;
}

export function play(prev: State, d: Delivery): { ball: EngineBall; state: State } {
  if (prev.done) throw new Error("the match is over");
  const state: State = { ...prev, inn: { ...prev.inn, bowlerOvers: prev.inn.bowlerOvers.slice() } };
  const inn = state.inn;
  const batting = state.teams[inn.battingTeam].players;
  const bowling = state.teams[inn.battingTeam === 0 ? 1 : 0].players;

  const bowlerIdx = bowling.indexOf(d.bowler);
  if (bowlerIdx < 0) throw new Error(`unknown bowler ${d.bowler}`);
  if (inn.bowler === null) {
    inn.bowler = bowlerIdx;
    inn.bowlerOvers[bowlerIdx] = (inn.bowlerOvers[bowlerIdx] ?? 0) + 1;
  } else if (inn.bowler !== bowlerIdx) {
    throw new Error("the bowler cannot change mid-over");
  }

  const legal = d.extraType !== "wide" && d.extraType !== "noball";
  const over = Math.floor(inn.legalBalls / 6) + 1;
  const strikerName = batting[inn.striker]!;
  const nonStrikerName = batting[inn.nonStriker]!;

  inn.runs += d.runsBat + d.extras;
  inn.deliveriesInOver += 1;
  if (legal) {
    inn.legalBalls += 1;
    inn.legalInOver += 1;
  }

  let striker = inn.striker;
  let nonStriker = inn.nonStriker;
  if (runsRun(d) % 2 === 1) [striker, nonStriker] = [nonStriker, striker];

  if (d.wicket) {
    inn.wickets += 1;
    const replacement = inn.wickets < 10 ? inn.nextBatter++ : -1;
    if (batting[striker] === d.wicket.out) striker = replacement;
    else if (batting[nonStriker] === d.wicket.out) nonStriker = replacement;
    else throw new Error(`${d.wicket.out} is not at the crease`);
  }

  const overComplete = legal && inn.legalInOver === 6;
  const ballInOver = inn.deliveriesInOver;
  const overLabel = `${over - 1}.${inn.legalInOver}`;
  if (overComplete) {
    [striker, nonStriker] = [nonStriker, striker];
    inn.legalInOver = 0;
    inn.deliveriesInOver = 0;
    inn.lastOverBowler = inn.bowler;
    inn.bowler = null;
  }
  inn.striker = striker;
  inn.nonStriker = nonStriker;
  inn.freeHit = d.extraType === "noball";

  const chased = state.innings === 2 && state.target !== null && inn.runs >= state.target;
  const inningsEnd = inn.wickets >= 10 || inn.legalBalls >= MAX_BALLS || chased;
  const runEnd = inningsEnd && state.innings === 2;

  const ball: EngineBall = {
    innings: state.innings, over, ballInOver, overLabel, legal,
    striker: strikerName, nonStriker: nonStrikerName, bowler: d.bowler,
    runsBat: d.runsBat, extras: d.extras, extraType: d.extraType, wicket: d.wicket,
    shot: d.shot, zone: d.zone, speedKph: d.speedKph,
    overEnd: overComplete || inningsEnd, inningsEnd, runEnd,
    score: { runs: inn.runs, wickets: inn.wickets, legalBalls: inn.legalBalls, target: state.target },
  };

  if (runEnd) state.done = true;
  else if (inningsEnd) {
    state.innings = 2;
    state.target = inn.runs + 1;
    state.inn = freshInnings(inn.battingTeam === 0 ? 1 : 0);
  }
  return { ball, state };
}

type Phase = "powerplay" | "middle" | "death";
const phaseOf = (over: number): Phase => (over <= 6 ? "powerplay" : over <= 15 ? "middle" : "death");

const SHOTS_FOR: Record<number, ReadonlyArray<readonly [Shot, number]>> = {
  0: [["defended", 5], ["left_alone", 3], ["missed", 2], ["cover_drive", 0.4], ["pull", 0.3]],
  1: [["defended", 3], ["glance", 3], ["flick", 2], ["cut", 1], ["straight_drive", 1], ["on_drive", 1], ["cover_drive", 1]],
  2: [["cut", 2], ["glance", 2], ["flick", 2], ["on_drive", 1], ["cover_drive", 1], ["pull", 1]],
  3: [["cover_drive", 2], ["straight_drive", 2], ["cut", 1], ["flick", 1]],
  4: [["cover_drive", 4], ["straight_drive", 3], ["on_drive", 2], ["cut", 3], ["pull", 2], ["sweep", 2], ["glance", 2], ["edged", 1], ["flick", 2], ["hook", 1]],
  6: [["lofted", 5], ["slog", 3], ["pull", 3], ["hook", 1], ["sweep", 1], ["scoop", 1], ["straight_drive", 2]],
};
const ZONES_FOR: Record<Shot, ReadonlyArray<Zone>> = {
  defended: ["bowler", "straight", "cover", "point"], left_alone: ["none"], missed: ["none", "behind_keeper"],
  edged: ["third_man", "behind_keeper", "point"], straight_drive: ["straight", "long_off", "long_on"],
  cover_drive: ["cover", "long_off"], on_drive: ["midwicket", "long_on"], cut: ["point", "third_man"],
  pull: ["midwicket", "square_leg"], hook: ["fine_leg", "square_leg"], sweep: ["square_leg", "midwicket", "fine_leg"],
  reverse_sweep: ["third_man", "point"], flick: ["midwicket", "square_leg", "fine_leg"], glance: ["fine_leg", "square_leg"],
  lofted: ["long_on", "long_off", "midwicket"], slog: ["midwicket", "long_on", "square_leg"], scoop: ["fine_leg", "third_man"],
};
const CAUGHT_SHOTS: ReadonlyArray<Shot> = ["lofted", "slog", "pull", "edged", "cover_drive", "sweep", "hook"];

function feasible(caps: number[], last: number, remaining: number): boolean {
  if (caps.reduce((a, b) => a + b, 0) < remaining) return false;
  return caps.every((c, i) => c <= (i === last ? Math.floor(remaining / 2) : Math.ceil(remaining / 2)));
}

function chooseBowler(state: State, rng: Rng): number {
  const inn = state.inn;
  const team = state.teams[inn.battingTeam === 0 ? 1 : 0];
  const caps = team.bowlers.map((p) => MAX_BOWLER_OVERS - (inn.bowlerOvers[p] ?? 0));
  const remaining = OVERS - Math.floor(inn.legalBalls / 6);
  const options = team.bowlers
    .map((p, i) => ({ p, i, cap: caps[i]! }))
    .filter((o) => o.cap > 0 && o.p !== inn.lastOverBowler);
  if (!options.length) throw new Error("no bowler available");
  const ok = options.filter((o) => {
    const after = caps.map((c, i) => (i === o.i ? c - 1 : c));
    return feasible(after, o.i, remaining - 1);
  });
  const pool = ok.length ? ok : options;
  return rng.weighted(pool.map((o) => [o.p, o.cap * o.cap] as const));
}

function speedFor(bowlerIdx: number, rng: Rng): number {
  if (bowlerIdx >= 9) return 128 + rng.int(20);
  if (bowlerIdx >= 7) return 112 + rng.int(14);
  return 78 + rng.int(20);
}

export function generate(state: State, rng: Rng): { delivery: Delivery; bowlerIdx: number } {
  const inn = state.inn;
  const bowlerIdx = inn.bowler ?? chooseBowler(state, rng);
  const bowling = state.teams[inn.battingTeam === 0 ? 1 : 0].players;
  const batting = state.teams[inn.battingTeam].players;
  const over = Math.floor(inn.legalBalls / 6) + 1;
  const table = outcomes[phaseOf(over)];
  let key = rng.weighted(Object.entries(table) as Array<[string, number]>);
  if (inn.freeHit && key.startsWith("w_") && key !== "w_runout") key = "0";

  const d: Delivery = {
    bowler: bowling[bowlerIdx]!, runsBat: 0, extras: 0, extraType: null, wicket: null,
    shot: "defended", zone: "bowler", speedKph: speedFor(bowlerIdx, rng),
  };
  const fielder = () => {
    const others = bowling.filter((_, i) => i !== bowlerIdx);
    return rng.pick(others);
  };
  const pickShot = (runs: number) => {
    d.shot = rng.weighted(SHOTS_FOR[runs]!);
    d.zone = rng.pick(ZONES_FOR[d.shot]);
  };

  switch (key) {
    case "wide":
      d.extraType = "wide";
      d.extras = rng.weighted([[1, 92], [2, 3], [5, 5]]);
      d.shot = "left_alone"; d.zone = "none";
      break;
    case "noball":
      d.extraType = "noball"; d.extras = 1;
      d.runsBat = rng.weighted([[0, 50], [1, 25], [2, 5], [4, 15], [6, 5]]);
      pickShot(d.runsBat);
      break;
    case "bye":
      d.extraType = "bye"; d.extras = rng.weighted([[1, 60], [2, 15], [4, 25]]);
      d.shot = "missed"; d.zone = "behind_keeper";
      break;
    case "legbye":
      d.extraType = "legbye"; d.extras = rng.weighted([[1, 70], [2, 15], [4, 15]]);
      d.shot = "missed"; d.zone = rng.pick(["fine_leg", "square_leg"] as const);
      break;
    case "w_bowled":
      d.wicket = { kind: "bowled", out: batting[inn.striker]! };
      d.shot = rng.pick(["missed", "defended", "cover_drive"] as const); d.zone = "none";
      break;
    case "w_lbw":
      d.wicket = { kind: "lbw", out: batting[inn.striker]! };
      d.shot = "missed"; d.zone = "none";
      break;
    case "w_stumped":
      d.wicket = { kind: "stumped", out: batting[inn.striker]!, fielder: bowling[WICKETKEEPER]! };
      d.shot = "missed"; d.zone = "behind_keeper";
      break;
    case "w_caught": {
      d.shot = rng.pick(CAUGHT_SHOTS);
      d.zone = rng.pick(ZONES_FOR[d.shot]);
      const caughtBehind = d.shot === "edged";
      d.wicket = {
        kind: "caught", out: batting[inn.striker]!,
        fielder: caughtBehind ? bowling[WICKETKEEPER]! : rng.next() < 0.08 ? d.bowler : fielder(),
      };
      break;
    }
    case "w_runout":
      d.runsBat = rng.weighted([[0, 50], [1, 35], [2, 15]]);
      d.shot = rng.pick(["defended", "glance", "flick"] as const);
      d.zone = rng.pick(ZONES_FOR[d.shot]);
      d.wicket = { kind: "runout", out: batting[rng.next() < 0.6 ? inn.striker : inn.nonStriker]!, fielder: fielder() };
      break;
    default:
      d.runsBat = Number(key);
      pickShot(d.runsBat);
  }
  return { delivery: d, bowlerIdx };
}

export function nextBall(state: State): { ball: EngineBall; state: State } {
  const rng = new Rng(state.rng);
  const { delivery } = generate(state, rng);
  const result = play({ ...state, rng: rng.state }, delivery);
  return result;
}

export function playMatch(teams: Teams, seed: number): EngineBall[] {
  let s = newMatch(teams, seed);
  const balls: EngineBall[] = [];
  while (!s.done) {
    const r = nextBall(s);
    balls.push(r.ball);
    s = r.state;
  }
  return balls;
}

/** Rebuilds the state from saved balls. The random generator restarts from a fresh seed. */
export function replay(balls: ReadonlyArray<EngineBall>, teams: Teams, rngSeed: number): State {
  const first = balls[0];
  const firstBatting: 0 | 1 = !first || teams[0].players.includes(first.striker) ? 0 : 1;
  let state = newMatchWith(teams, firstBatting, seedToState(rngSeed));
  for (const b of balls) {
    const next = play(state, b).state;
    state = next;
  }
  return state;
}
