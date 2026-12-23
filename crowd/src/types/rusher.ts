import type { FanType } from "./index.js";

const WITHIN_MS = 10_000;

/** Arrives within 10 s of a wicket as a new fan, so it asks for a replay. Tests connection bursts. */
export const rusher: FanType = {
  name: "rusher",
  arrival: (rng, ctx) => ({ afterWicketWithinMs: WITHIN_MS, orBy: (0.5 + rng() * 0.3) * ctx.durationMs }),
};
