import { bucketOf, pointsFor, type Ball, type Bucket } from "@krikbuzz/shared";

export const BALL_MS = 2500;
export const OVER_MS = 6 * BALL_MS;
const LAST_OVER = 20;
const INNINGS_BALLS = 120;

export type Outcome = number | "W";

export const runsOfBall = (b: Ball) => b.runsBat + b.extras;
export const runsOf = (balls: ReadonlyArray<Ball>) => balls.reduce((n, b) => n + runsOfBall(b), 0);
export const wicketsOf = (balls: ReadonlyArray<Ball>) => balls.filter((b) => b.wicket).length;
export const oversOf = (legalBalls: number) => `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What the animation and the ball tile are about: a wicket, or the runs off the bat or run by the batters. */
export const outcomeOf = (b: Ball): Outcome =>
  b.wicket ? "W" : b.extraType === "wide" || b.extraType === "noball" ? b.runsBat : runsOfBall(b);

/** The short text printed on a ball tile. */
export function markOf(b: Ball): string {
  if (b.wicket) return "W";
  switch (b.extraType) {
    case "wide": return b.extras > 1 ? `${b.extras}wd` : "wd";
    case "noball": return b.runsBat ? `${b.runsBat}nb` : "nb";
    case "bye": return `${b.extras}b`;
    case "legbye": return `${b.extras}lb`;
    case null: return String(b.runsBat);
  }
}

export function labelOf(b: Ball): string {
  if (b.wicket) return "Wicket";
  if (b.extraType === "wide") return b.extras > 1 ? `Wide, ${b.extras} runs` : "Wide";
  if (b.extraType === "noball") return b.runsBat ? `No ball and ${plural(b.runsBat, "run")}` : "No ball";
  if (b.extraType) return `${plural(b.extras, b.extraType === "bye" ? "bye" : "leg bye")}`;
  return b.runsBat === 6 ? "Six" : b.runsBat === 4 ? "Four" : b.runsBat === 0 ? "Dot ball" : plural(b.runsBat, "run");
}

const words = (s: string) => s.replaceAll("_", " ");

/** Used for older balls, which have no commentary line. */
export function describeBall(b: Ball): string {
  if (b.wicket) return `${b.wicket.out} ${b.wicket.kind === "runout" ? "run out" : b.wicket.kind}`;
  if (b.extraType === "wide" || b.extraType === "noball") return `${labelOf(b)} from ${b.bowler}`;
  const shot = words(b.shot);
  const where = b.zone === "none" || b.zone === "bowler" ? "" : ` to ${words(b.zone)}`;
  return `${shot[0]!.toUpperCase()}${shot.slice(1)}${where}`;
}

export function currentRun(balls: ReadonlyArray<Ball>): Ball[] {
  const last = balls[balls.length - 1];
  return last ? balls.filter((b) => b.runId === last.runId) : [];
}

export const overBalls = (balls: ReadonlyArray<Ball>, innings: number, over: number) =>
  balls.filter((b) => b.innings === innings && b.over === over);

export function tally(balls: ReadonlyArray<Ball>): string {
  const runs = runsOf(balls), wickets = wicketsOf(balls);
  if (balls.filter((b) => b.legal).length === 6 && !runs) return wickets > 1 ? `Maiden, ${wickets} wickets` : wickets ? "Wicket maiden" : "Maiden";
  return `${plural(runs, "run")}${wickets ? `, ${plural(wickets, "wicket")}` : ""}`;
}

export type OverKey = { runId: number; innings: 1 | 2; over: number };

/** The one over that can be predicted now. Null in the last over of the match, until the next run starts. */
export function openOver(last: Ball | undefined): OverKey | null {
  if (!last) return null;
  if (last.runEnd) return { runId: last.runId + 1, innings: 1, over: 1 };
  if (last.innings === 1 && (last.inningsEnd || last.over >= LAST_OVER)) return { runId: last.runId, innings: 2, over: 1 };
  if (last.over >= LAST_OVER) return null;
  return { runId: last.runId, innings: last.innings, over: last.over + 1 };
}

/** Time until the open over's first ball, which is when it locks. `now` is the server's time. */
export function lockMsLeft(balls: ReadonlyArray<Ball>, now: number): number {
  const last = balls[balls.length - 1];
  if (!last) return 0;
  const bowled = overBalls(currentRun(balls), last.innings, last.over).filter((b) => b.legal).length;
  const left = last.overEnd || last.inningsEnd ? 0 : Math.max(0, 6 - bowled);
  return Math.min(OVER_MS, Math.max(0, (left + 1) * BALL_MS - (now - Date.parse(last.bowledAt))));
}

export type Pick = OverKey & { bucket: Bucket };
export type PickState =
  | { kind: "waiting" }
  | { kind: "locked" }
  | { kind: "scored"; runs: number; points: number }
  | { kind: "void" };

/** Worked out only from balls already on screen, so a delayed fan is never told a result early. */
export function pickState(pick: Pick, balls: ReadonlyArray<Ball>): PickState {
  const mine = balls.filter((b) => b.runId === pick.runId && b.innings === pick.innings && b.over === pick.over);
  if (mine.some((b) => b.overEnd || b.inningsEnd)) {
    const runs = runsOf(mine);
    return { kind: "scored", runs, points: pointsFor(pick.bucket, bucketOf(runs)) };
  }
  if (mine.length) return { kind: "locked" };
  const last = balls[balls.length - 1];
  const passed = last && (last.runId > pick.runId || (last.runId === pick.runId && last.innings > pick.innings));
  return passed ? { kind: "void" } : { kind: "waiting" };
}

/** "Target 168, need 40 from 30 balls", or the result once the match is over. */
export function chaseText(last: Ball | undefined, teams: readonly [string, string]): string | null {
  const target = last?.score.target;
  if (!last || target === null || target === undefined) return null;
  const need = target - last.score.runs;
  if (last.runEnd) {
    if (need <= 0) return `${teams[1]} won by ${plural(10 - last.score.wickets, "wicket")}`;
    return need === 1 ? "Match tied" : `${teams[0]} won by ${plural(need - 1, "run")}`;
  }
  return `Target ${target}, need ${Math.max(0, need)} from ${plural(INNINGS_BALLS - last.score.legalBalls, "ball")}`;
}

export const rateOf = (b: Ball | undefined) =>
  b && b.score.legalBalls ? ((b.score.runs * 6) / b.score.legalBalls).toFixed(2) : "0.00";

export const ordinal = (n: number) =>
  `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th")}`;
