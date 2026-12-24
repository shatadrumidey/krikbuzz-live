import { describe, expect, it } from "vitest";
import { DEFAULT_TEAMS, playMatch, scorecard } from "@krikbuzz/engine";
import { SUMMARY_SENTENCES, checkSummarySentence, describeHighlights, pickHighlights } from "./summary.js";

const innings = (seed: number, n: 1 | 2) => playMatch(DEFAULT_TEAMS, seed).filter((b) => b.innings === n);

describe("innings summary", () => {
  it("every shipped sentence passes the checker, and each kind has at least 6", () => {
    for (const [kind, list] of Object.entries(SUMMARY_SENTENCES)) {
      expect(list.length).toBeGreaterThanOrEqual(6);
      for (const t of list) expect(checkSummarySentence(kind as keyof typeof SUMMARY_SENTENCES, t), t).toBeNull();
    }
  });

  it("the checker rejects digits, number words, names, unknown and missing slots", () => {
    const c = (t: string) => checkSummarySentence("over", t);
    expect(c("Over {over} cost {runs} off {bowler}.")).toBeNull();
    expect(c("Over {over} cost 12 off {bowler} {runs}.")).not.toBeNull();
    expect(c("Over {over} cost ten off {bowler} {runs}.")).not.toBeNull();
    expect(c("Over {over} cost {runs} off {bowler} and Atkins.")).not.toBeNull();
    expect(c("Over {over} cost {runs} off {bowler} {mystery}.")).not.toBeNull();
    expect(c("Over {over} cost {runs}.")).not.toBeNull();
  });

  it("picks the biggest over, best partnership and highest-scoring dismissed batter, from the balls only", () => {
    for (let seed = 1; seed <= 30; seed++) {
      for (const n of [1, 2] as const) {
        const balls = innings(seed, n);
        const hs = pickHighlights(balls);
        const card = scorecard(balls).innings[0]!;
        const over = hs.find((h) => h.kind === "over");
        expect(over && over.kind === "over" && over.runs).toBe(Math.max(...card.overRuns.map((o) => o.runs)));
        const stand = hs.find((h) => h.kind === "partnership");
        expect(stand && stand.kind === "partnership" && stand.runs).toBe(Math.max(...card.partnerships.map((p) => p.runs)));
        const gone = card.batters.filter((b) => b.out !== null);
        const wk = hs.find((h) => h.kind === "wicket");
        if (gone.length) expect(wk && wk.kind === "wicket" && wk.runs).toBe(Math.max(...gone.map((b) => b.runs)));
        else expect(wk).toBeUndefined();
        expect(hs.length).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it("describes them with only the facts: every digit run in the text is a fact value", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const hs = pickHighlights(innings(seed, 1));
      const lines = describeHighlights(hs, `run:${seed}`);
      expect(lines.length).toBe(hs.length);
      lines.forEach((line, i) => {
        const h = hs[i]!;
        const allowed = new Set<string>();
        if (h.kind === "over") { allowed.add(String(h.over)); allowed.add(String(h.runs)); }
        if (h.kind === "partnership") { allowed.add(String(h.runs)); allowed.add(String(h.balls)); }
        if (h.kind === "wicket") { allowed.add(String(h.runs)); allowed.add(String(h.balls)); }
        for (const d of line.match(/\d+/g) ?? []) expect(allowed.has(d), `${line} (${d})`).toBe(true);
        expect(line).not.toMatch(/[{}]/);
        expect(line).toMatch(/^[A-Z]/);
      });
    }
  });

  it("the same seed gives the same sentence, and singular units read right", () => {
    const hs = pickHighlights(innings(4, 1));
    expect(describeHighlights(hs, "x")).toEqual(describeHighlights(hs, "x"));
    const lines = describeHighlights([{ kind: "partnership", batter1: "A. B", batter2: "C. D", runs: 1, balls: 1 }], "s");
    expect(lines[0]).toContain("1 run");
    expect(lines[0]).toContain("1 ball");
    expect(lines[0]).not.toMatch(/1 runs|1 balls/);
  });
});
