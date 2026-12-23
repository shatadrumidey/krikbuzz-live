import type { FanType } from "./index.js";

/** Connects and watches. Tests plain delivery and memory. */
export const steady: FanType = {
  name: "steady",
  arrival: (rng, ctx) => ({ at: ctx.mode === "uniform" ? 0 : rng() * ctx.durationMs * 0.3 }),
};
