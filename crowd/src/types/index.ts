import type { Fan } from "../fan.js";
import type { Moment } from "../parse.js";
import type { Rng } from "../rng.js";

export type ArrivalCtx = { durationMs: number; mode: "uniform" | "match-day" };
export type Arrival = { at: number } | { afterWicketWithinMs: number; orBy: number };

/**
 * A fan type is data plus four small functions. To add a type, write one file and list it in registry.ts.
 */
export type FanType = {
  name: string;
  /** when the fan first connects, in ms from the start of the run */
  arrival(rng: Rng, ctx: ArrivalCtx): Arrival;
  /** called once, right after the fan connects for the first time */
  start?(fan: Fan, rng: Rng, ctx: ArrivalCtx): void;
  /** called for every ball the controller sees, only for fans of this type */
  onBall?(fan: Fan, m: Moment, rng: Rng): void;
  /** ms after arriving when the fan leaves for good, or null to stay */
  leaving?(rng: Rng, ctx: ArrivalCtx): number | null;
  /** HTTP actions need a token from the pre-made users file */
  needsToken?: boolean;
};
