import { readFileSync } from "node:fs";
import type { FanType } from "./index.js";

// The abusive and link messages come from the moderation test file, so no new offensive text is written here.
const cases = (JSON.parse(readFileSync(new URL("../../../tests/moderation.json", import.meta.url), "utf8")) as { cases: Array<{ text: string; expected: string }> }).cases;
const BAD = cases.filter((c) => c.expected !== "allow").map((c) => c.text);

/** Abuse, spam, double and late predictions. Tests every rule the server enforces. */
export const troll: FanType = {
  name: "troll",
  needsToken: true,
  arrival: (rng, ctx) => ({ at: rng() * ctx.durationMs * 0.1 }),
  onBall(fan, m, rng) {
    if (rng() > 0.25) return;
    const act = Math.floor(rng() * 4);
    const path = `/api/matches/${fan.matchId}`;
    if (act === 0 && BAD.length) void fan.call("troll-abuse", "POST", `${path}/chat`, { text: BAD[Math.floor(rng() * BAD.length)] });
    else if (act === 1) for (let i = 0; i < 7; i++) void fan.call("troll-spam", "POST", `${path}/chat`, { text: "goal goal goal" });
    else if (act === 2) {
      const next = { innings: m.innings, over: Math.min(20, m.over + 1), bucket: "0-5" as const };
      void fan.call("troll-double", "POST", `${path}/predictions`, next);
      void fan.call("troll-double", "POST", `${path}/predictions`, next);
    } else void fan.call("troll-late", "POST", `${path}/predictions`, { innings: m.innings, over: Math.max(1, m.over - 1), bucket: "11+" });
  },
};
