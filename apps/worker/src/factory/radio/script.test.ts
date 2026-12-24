import { describe, expect, it } from "vitest";
import { DEFAULT_TEAMS, playMatch } from "@krikbuzz/engine";
import { MAX_WORDS, MIN_WORDS, type OverKind, TEMPLATES, checkTemplate, fittingScripts, overFacts, scriptFor } from "./script.js";

describe("radio scripts", () => {
  it("every template passes the checker", () => {
    for (const [kind, list] of Object.entries(TEMPLATES)) list.forEach((t, i) => expect(checkTemplate(kind as OverKind, t), `${kind}:${i}`).toBeNull());
  });

  it("the checker rejects digits, number words, names, unknown slots, wrong tags and reactions", () => {
    const one = (text: string, kind: OverKind = "quiet") => checkTemplate(kind, [{ speaker: 0, text }]);
    expect(one("It is 88 for two {score}")).not.toBeNull();
    expect(one("They need ten more {score}")).not.toBeNull();
    expect(one(`${DEFAULT_TEAMS[0].players[0]!.split(" ").pop()} is in {score}`)).not.toBeNull();
    expect(one("Now {mystery} here")).not.toBeNull();
    expect(one("[excited] Wow {score}", "quiet")).not.toBeNull();
    expect(one("[excited] Wow {score}", "wicket")).toBeNull();
    expect(one("[sad] Oh {score}", "wicket")).not.toBeNull();
    expect(one("Nice,[[oh wow]] {score}")).not.toBeNull();
  });

  it("every over of 40 matches finds at least one script of 20 to 28 spoken words, and fills only from facts", () => {
    let overs = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (const f of overFacts(playMatch(DEFAULT_TEAMS, seed))) {
        overs++;
        const fits = fittingScripts(f);
        expect(fits.length, `seed ${seed} innings ${f.innings} over ${f.over} ${f.kind}`).toBeGreaterThan(0);
        for (const s of fits) {
          expect(s.spoken).not.toMatch(/[{}\d[\]]/);
          const n = s.spoken.split(/\s+/).length;
          expect(n >= MIN_WORDS && n <= MAX_WORDS).toBe(true);
        }
      }
    }
    expect(overs).toBeGreaterThan(1000);
  }, 30_000);

  it("over facts agree with the balls", () => {
    const balls = playMatch(DEFAULT_TEAMS, 5);
    const facts = overFacts(balls);
    const first = facts[0]!;
    const inOver = balls.filter((b) => b.innings === first.innings && b.over === first.over);
    expect(first.overRuns).toBe(inOver.reduce((n, b) => n + b.runsBat + b.extras, 0));
    expect(first.legalBalls).toBe(inOver.filter((b) => b.legal).length);
    for (const f of facts) if (f.kind === "wicket") expect(f.overWickets).toBeGreaterThan(0);
  });

  it("every sentence of a filled script starts with a capital", () => {
    for (const f of overFacts(playMatch(DEFAULT_TEAMS, 3))) for (const sc of fittingScripts(f)) expect(sc.spoken, sc.template).not.toMatch(/(^|[.!?]\s+)[a-z]/);
  });

  it("attempt 3 uses a different script from attempt 1 and 2 when more than one fits", () => {
    for (const f of overFacts(playMatch(DEFAULT_TEAMS, 9)).slice(0, 12)) {
      if (fittingScripts(f).length < 2) continue;
      expect(scriptFor(f, 1)!.template).toBe(scriptFor(f, 2)!.template);
      expect(scriptFor(f, 3)!.template).not.toBe(scriptFor(f, 1)!.template);
    }
  });
});
