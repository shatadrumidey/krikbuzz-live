import { between } from "../rng.js";
import type { FanType } from "./index.js";

const PAUSE_MS = [15_000, 40_000] as const;

/** Reads very slowly: stops reading the socket for a while, then catches up. The others must not feel it. */
export const slowphone: FanType = {
  name: "slowphone",
  arrival: (rng, ctx) => ({ at: rng() * ctx.durationMs * 0.1 }),
  start(fan, rng, ctx) {
    fan.slow = true;
    const cycles = 2;
    for (let i = 0; i < cycles; i++) {
      const when = between(rng, 0.1, 0.7) * ctx.durationMs;
      fan.after(when, () => {
        fan.ws?.pause();
        fan.after(between(rng, PAUSE_MS[0], PAUSE_MS[1]), () => fan.ws?.resume());
      });
    }
  },
};
