import { between } from "../rng.js";
import type { FanType } from "./index.js";

const OFFLINE_MS = [3000, 20_000] as const;
const DROPS = [1, 3] as const;

/** Drops for 3 to 20 s and returns with its last ball. Tests replay correctness. */
export const tunnel: FanType = {
  name: "tunnel",
  arrival: (rng, ctx) => ({ at: rng() * ctx.durationMs * 0.2 }),
  start(fan, rng, ctx) {
    const drops = Math.round(between(rng, DROPS[0], DROPS[1]));
    for (let i = 0; i < drops; i++) {
      const when = between(rng, 0.1, 0.8) * ctx.durationMs;
      fan.after(when, () => fan.dropFor(between(rng, OFFLINE_MS[0], OFFLINE_MS[1])));
    }
  },
};
