import { readFileSync } from "node:fs";
import type { FanType } from "./index.js";

const LINES = (JSON.parse(readFileSync(new URL("../../data/chat-lines.json", import.meta.url), "utf8")) as { lines: string[] }).lines;
const CHANCE_AFTER_BIG_MOMENT = 0.15;

/** Posts after wickets, fours and sixes. Tests chat fan-out and its memory. */
export const chatter: FanType = {
  name: "chatter",
  needsToken: true,
  arrival: (rng, ctx) => ({ at: rng() * ctx.durationMs * 0.1 }),
  onBall(fan, m, rng) {
    if (!(m.wicket || m.runs >= 4) || rng() > CHANCE_AFTER_BIG_MOMENT) return;
    const text = LINES[Math.floor(rng() * LINES.length)]!;
    fan.after(200 + rng() * 2500, () => void fan.call("chat", "POST", `/api/matches/${fan.matchId}/chat`, { text }));
  },
};
