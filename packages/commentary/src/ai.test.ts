import { describe, expect, it } from "vitest";
import { DEFAULT_TEAMS, playMatch } from "@krikbuzz/engine";
import { AI_LIBRARY, AI_SUMMARY_SENTENCES, LinePicker, SEED_LIBRARY, buildLibrary, checkLine, checkSummarySentence, describeHighlights, situationOf, squadWords } from "./index.js";

const squad = squadWords(DEFAULT_TEAMS);
const first = () => 0;
function find(want: (s: ReturnType<typeof situationOf>) => boolean) {
  for (let seed = 1; seed <= 40; seed++) {
    const balls = playMatch(DEFAULT_TEAMS, seed);
    for (let i = 0; i < balls.length; i++) {
      const ball = balls[i]!, earlier = balls.slice(0, i);
      if (want(situationOf(ball, earlier))) return { ball, earlier };
    }
  }
  throw new Error("no such ball");
}
const written = "{batter} finds the rope while {bowler} looks on.";

describe("AI-written lines", () => {
  it("every saved AI line passes the checker", () => {
    for (const [key, lines] of Object.entries(AI_LIBRARY)) {
      for (const t of lines) expect(checkLine(key, t, squad), `${key}: ${t}`).toEqual({ ok: true });
    }
  });

  it("are used before the built-in ones, even when a built-in line is more specific", () => {
    const { ball, earlier } = find((s) => s.result === "four" && s.flags.length === 0);
    const picker = new LinePicker(buildLibrary(DEFAULT_TEAMS, { four: [written] }), first);
    const built = Object.values(SEED_LIBRARY).flat();
    expect(built).not.toContain(picker.pick(ball, earlier).template);
  });

  it("do not push out a built-in milestone line", () => {
    const { ball, earlier } = find((s) => s.flags[0] === "freehit");
    const picker = new LinePicker({ "flag.freehit": SEED_LIBRARY["flag.freehit"]!, [situationOf(ball, earlier).result]: [written] }, first);
    expect(SEED_LIBRARY["flag.freehit"]).toContain(picker.pick(ball, earlier).template);
  });
});

describe("AI-written innings summaries", () => {
  it("pass the checker, and are the ones an innings is described with", () => {
    for (const [kind, list] of Object.entries(AI_SUMMARY_SENTENCES)) {
      expect(list.length, kind).toBeGreaterThanOrEqual(5);
      for (const t of list) expect(checkSummarySentence(kind as keyof typeof AI_SUMMARY_SENTENCES, t), t).toBeNull();
    }
    const stand = { kind: "partnership" as const, batter1: "A", batter2: "B", runs: 40, balls: 30 };
    const filled = AI_SUMMARY_SENTENCES.partnership.map((t) => t.replace("{batter1}", "A").replace("{batter2}", "B").replace("{runs}", "40 runs").replace("{balls}", "30 balls"));
    for (let n = 0; n < 20; n++) expect(filled).toContain(describeHighlights([stand], `seed ${n}`)[0]);
  });
});
