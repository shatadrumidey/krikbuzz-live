import type { Ball } from "@krikbuzz/shared";

export type BallLike = Pick<Ball, "innings" | "over" | "striker" | "bowler" | "runsBat" | "extras" | "extraType" | "wicket"
  | "shot" | "zone" | "runEnd" | "score">;

export const FLAGS = ["win", "hundred", "hattrick", "fifty", "freehit"] as const;
export type Flag = (typeof FLAGS)[number];

export const RESULTS = [
  "dot", "one", "two", "three", "four", "five", "six", "wide", "noball", "bye", "legbye",
  "w_bowled", "w_caught", "w_lbw", "w_runout", "w_stumped",
] as const;
export type Result = (typeof RESULTS)[number];

export const SHOT_GROUPS = ["defence", "edge", "drive", "cut", "pull", "sweep", "flick", "loft"] as const;
export type ShotGroup = (typeof SHOT_GROUPS)[number];
export type Phase = "powerplay" | "middle" | "death";

const GROUP_OF: Record<Ball["shot"], ShotGroup> = {
  defended: "defence", left_alone: "defence", missed: "defence", edged: "edge",
  straight_drive: "drive", cover_drive: "drive", on_drive: "drive", cut: "cut", pull: "pull", hook: "pull",
  sweep: "sweep", reverse_sweep: "sweep", scoop: "sweep", flick: "flick", glance: "flick", lofted: "loft", slog: "loft",
};
const RUN_RESULT: Result[] = ["dot", "one", "two", "three", "four", "five", "six"];

export const resultOf = (b: BallLike): Result => {
  if (b.wicket) return `w_${b.wicket.kind}` as Result;
  if (b.extraType === "wide") return "wide";
  if (b.extraType === "noball") return "noball";
  if (b.extraType === "bye") return "bye";
  if (b.extraType === "legbye") return "legbye";
  return RUN_RESULT[Math.min(b.runsBat, 6)] ?? "dot";
};

export const phaseOf = (over: number): Phase => (over <= 6 ? "powerplay" : over <= 15 ? "middle" : "death");

/** Results where the bat made contact, so a shot group says something true. */
const SHOT_RESULTS = new Set<Result>(["dot", "one", "two", "three", "four", "five", "six", "w_bowled", "w_caught", "w_lbw", "w_stumped"]);

const creditedToBowler = (b: BallLike) => b.wicket !== null && b.wicket.kind !== "runout";

export type Situation = { result: Result; shot: ShotGroup | null; phase: Phase; flags: Flag[]; key: string };

/** `earlier` is every ball of the same run before this one, oldest first. */
export function situationOf(ball: BallLike, earlier: ReadonlyArray<BallLike>): Situation {
  const result = resultOf(ball);
  const shot = SHOT_RESULTS.has(result) ? GROUP_OF[ball.shot] : null;
  const phase = phaseOf(ball.over);
  const flags: Flag[] = [];
  const inn = earlier.filter((e) => e.innings === ball.innings);

  if (ball.runEnd && ball.innings === 2 && ball.score.target !== null && ball.score.runs >= ball.score.target) flags.push("win");
  if (ball.runsBat > 0) {
    const before = inn.reduce((n, e) => (e.striker === ball.striker ? n + e.runsBat : n), 0);
    if (before < 100 && before + ball.runsBat >= 100) flags.push("hundred");
    else if (before < 50 && before + ball.runsBat >= 50) flags.push("fifty");
  }
  if (creditedToBowler(ball)) {
    const prev = inn.slice(-2);
    if (prev.length === 2 && prev.every((e) => e.bowler === ball.bowler && creditedToBowler(e))) flags.push("hattrick");
  }
  if (inn[inn.length - 1]?.extraType === "noball") flags.push("freehit");
  flags.sort((a, b) => FLAGS.indexOf(a) - FLAGS.indexOf(b));

  const base = shot ? `${result}.${shot}.${phase}` : `${result}.${phase}`;
  return { result, shot, phase, flags, key: flags.length ? `${base}+${flags.join("+")}` : base };
}

/** Pool keys from most specific to the one every ball falls back to. */
export function poolKeys(s: Situation): string[] {
  const keys: string[] = s.flags.map((f) => `flag.${f}`);
  if (s.shot) keys.push(`${s.result}.${s.shot}.${s.phase}`, `${s.result}.${s.shot}`);
  else keys.push(`${s.result}.${s.phase}`);
  keys.push(s.result);
  return keys;
}
