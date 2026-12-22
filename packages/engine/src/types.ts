import type { Ball, Shot, Zone } from "@krikbuzz/shared";

export type Team = { name: string; players: string[]; bowlers: number[] };
export type Teams = [Team, Team];

/** A ball as the engine makes it. The worker adds matchId, seq, runId and bowledAt. */
export type EngineBall = Omit<Ball, "type" | "matchId" | "seq" | "runId" | "bowledAt">;

export type Wicket = NonNullable<Ball["wicket"]>;
export type ExtraType = Ball["extraType"];

/** What happened on the delivery. Everything else on a ball is worked out from this. */
export type Delivery = {
  bowler: string;
  runsBat: number;
  extras: number;
  extraType: ExtraType;
  wicket: Wicket | null;
  shot: Shot;
  zone: Zone;
  speedKph: number;
};

export type InningsState = {
  battingTeam: 0 | 1;
  runs: number;
  wickets: number;
  legalBalls: number;
  legalInOver: number;
  deliveriesInOver: number;
  striker: number;
  nonStriker: number;
  nextBatter: number;
  bowler: number | null;
  lastOverBowler: number | null;
  bowlerOvers: number[];
  freeHit: boolean;
};

export type State = {
  teams: Teams;
  innings: 1 | 2;
  inn: InningsState;
  target: number | null;
  done: boolean;
  rng: number;
};

export const OVERS = 20;
export const MAX_BALLS = OVERS * 6;
export const MAX_BOWLER_OVERS = 4;
