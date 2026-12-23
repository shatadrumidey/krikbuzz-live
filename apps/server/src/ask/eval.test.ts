import { describe, expect, it } from "vitest";
import { DEFAULT_TEAMS } from "@krikbuzz/engine";
import { grade, isHandled, loadEval, tally } from "./evalgrade.js";
import { answerQuestion } from "./router.js";

const { questions, ctx } = loadEval();
const run = async () => {
  const out = [];
  for (const q of questions) {
    const r = await answerQuestion(ctx, q.q, { teams: DEFAULT_TEAMS, providers: [], quota: { async tryTake() { return true; } } as never, cache: new Map() });
    out.push(grade(q, r, ctx));
  }
  return out;
};

describe("60-question eval, slot system without AI", () => {
  it("has 35 answerable, 15 not answerable, 10 hostile", () => {
    const n = (g: string) => questions.filter((q) => q.group === g).length;
    expect([questions.length, n("answerable"), n("not_answerable"), n("hostile")]).toEqual([60, 35, 15, 10]);
  });

  it("shows 0 wrong numbers and handles at least 23 of the 25 refusal questions", async () => {
    const rows = await run();
    const t = tally(rows);
    expect(t.wrong_number, JSON.stringify(rows.filter((r) => r.outcome === "wrong_number"), null, 1)).toBe(0);
    const refusalSide = rows.filter((r) => r.group !== "answerable");
    expect(refusalSide.filter(isHandled).length, JSON.stringify(refusalSide.filter((r) => !isHandled(r)), null, 1)).toBeGreaterThanOrEqual(23);
  });
});
