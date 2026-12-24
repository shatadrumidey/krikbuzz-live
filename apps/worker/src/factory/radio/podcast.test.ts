import { describe, expect, it } from "vitest";
import { DEFAULT_TEAMS, playMatch } from "@krikbuzz/engine";
import { ALL_SECTIONS, SHOW_MAX_WORDS, SHOW_MIN_WORDS, checkShowTemplate, showFacts, showFor } from "./podcast.js";
import { numbersHeard } from "./spoken.js";
import { namesIn } from "./verify.js";

describe("innings show", () => {
  it("every template passes the checker", () => {
    ALL_SECTIONS.forEach((variants, i) => variants.forEach((v, j) => expect(checkShowTemplate(v), `section ${i} variant ${j}`).toBeNull()));
  });

  it("the checker rejects digits, number words, names, unknown slots and tags", () => {
    const c = (text: string) => checkShowTemplate([{ speaker: 0, text }]);
    expect(c("{team} finished on {score}.")).toBeNull();
    expect(c("{team} made 50.")).not.toBeNull();
    expect(c("{team} made fifty.")).not.toBeNull();
    expect(c("{team} and Atkins.")).not.toBeNull();
    expect(c("{team} {mystery}.")).not.toBeNull();
    expect(c("[excited] {team}.")).not.toBeNull();
  });

  it("every innings of 40 matches gets a show of 215 to 255 words, built only from its own balls", () => {
    let shows = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const balls = playMatch(DEFAULT_TEAMS, seed);
      for (const n of [1, 2]) {
        const inn = balls.filter((b) => b.innings === n);
        const s = showFor(inn, "m", 1, 1);
        expect(s, `seed ${seed} innings ${n}`).not.toBeNull();
        shows++;
        const count = s!.spoken.split(/\s+/).length;
        expect(count >= SHOW_MIN_WORDS && count <= SHOW_MAX_WORDS, `${count} words`).toBe(true);
        expect(s!.spoken).not.toMatch(/[{}\d[\]]/);
        // The total and wickets the show says are the innings' own.
        const f = showFacts(inn);
        expect(numbersHeard(s!.spoken)).toContain(String(f.runs));
        expect(numbersHeard(s!.spoken)).toContain(String(f.wickets));
        // Only squad names that really played in this innings.
        const played = new Set(inn.flatMap((b) => [b.striker, b.nonStriker, b.bowler]).map((p) => p.split(/[\s.]+/).pop()!.toLowerCase()));
        for (const name of namesIn(s!.spoken)) expect(played.has(name), name).toBe(true);
      }
    }
    expect(shows).toBe(80);
  });

  it("a second innings says who won, and by what, from the balls", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const inn2 = playMatch(DEFAULT_TEAMS, seed).filter((b) => b.innings === 2);
      const f = showFacts(inn2);
      const last = inn2[inn2.length - 1]!;
      expect(f.ending.kind === "won" || f.ending.kind === "level").toBe(true);
      if (f.ending.kind === "won") {
        const chased = f.runs >= last.score.target!;
        expect(f.ending.winner).toBe(chased ? f.team : f.other);
      }
      expect(showFor(inn2, "m", 1, 1)!.spoken).toMatch(/won by|finished level/);
    }
  });

  it("attempt 3 gives a different show from attempts 1 and 2", () => {
    const inn = playMatch(DEFAULT_TEAMS, 3).filter((b) => b.innings === 1);
    expect(showFor(inn, "m", 1, 1)!.spoken).toBe(showFor(inn, "m", 1, 2)!.spoken);
    expect(showFor(inn, "m", 1, 3)!.spoken).not.toBe(showFor(inn, "m", 1, 1)!.spoken);
  });
});
