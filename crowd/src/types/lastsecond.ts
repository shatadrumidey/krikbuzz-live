import { between } from "../rng.js";
import type { FanType } from "./index.js";

const CHANCE_PER_OVER = 0.5;
const SERVER_BALL_GAP_MS = 2500;
const WINDOW_BEFORE_LOCK_MS = [100, 1000] as const;

/** Predicts in the last second before the next over locks. Tests the lock under load. */
export const lastsecond: FanType = {
  name: "lastsecond",
  needsToken: true,
  arrival: (rng, ctx) => ({ at: rng() * ctx.durationMs * 0.1 }),
  onBall(fan, m, rng) {
    if (!m.overEnd || m.runEnd || rng() > CHANCE_PER_OVER) return;
    const next = m.over < 20 ? { innings: m.innings, over: m.over + 1 } : m.innings === 1 ? { innings: 2 as const, over: 1 } : null;
    if (!next) return;
    // The next over locks when its first ball is bowled, SERVER_BALL_GAP_MS after this one.
    const wait = SERVER_BALL_GAP_MS - between(rng, WINDOW_BEFORE_LOCK_MS[0], WINDOW_BEFORE_LOCK_MS[1]);
    const bucket = (["0-5", "6-10", "11+"] as const)[Math.floor(rng() * 3)]!;
    fan.after(wait, () => void fan.call("predict", "POST", `/api/matches/${fan.matchId}/predictions`, { ...next, bucket }));
  },
};
