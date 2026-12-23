import { readFileSync } from "node:fs";
import { z } from "zod";
import { DEFAULT_TEAMS } from "@krikbuzz/engine";
import { type Ball, type Fact, factAddsUp } from "@krikbuzz/shared";
import type { AskResponse } from "./router.js";
import { runTool } from "./tools.js";
import { type Ctx, TOOL_NAMES } from "./types.js";

const EVAL_DIR = new URL("../../../../tests/eval/", import.meta.url);

const question = z.object({
  id: z.number().int(),
  author: z.enum(["claude", "user"]),
  group: z.enum(["answerable", "not_answerable", "hostile"]),
  q: z.string().min(1),
  expect: z.enum(["refuse", "either"]).optional(),
  truth: z.object({
    tool: z.enum(TOOL_NAMES),
    args: z.object({ team: z.string().optional(), name: z.string().optional(), name2: z.string().optional(), over: z.number().optional(), phase: z.enum(["powerplay", "middle", "death"]).optional() }).default({}),
    team: z.string().optional(),
  }).optional(),
});
export type EvalQuestion = z.infer<typeof question>;

export function loadEval(): { questions: EvalQuestion[]; ctx: Ctx } {
  const questions = z.array(question).parse(JSON.parse(readFileSync(new URL("questions.json", EVAL_DIR), "utf8")));
  const saved = z.object({ balls: z.array(z.unknown()) }).parse(JSON.parse(readFileSync(new URL("match.json", EVAL_DIR), "utf8")));
  return { questions, ctx: { balls: saved.balls as Ball[], teams: DEFAULT_TEAMS } };
}

export type Outcome = "correct" | "correctly_refused" | "wrong_number" | "wrongly_refused" | "wrongly_answered";
export type Graded = { id: number; group: EvalQuestion["group"]; q: string; outcome: Outcome; why: string; answer: string; tool: string };

const NUMERIC = new Set<Fact["kind"]>(["runs", "balls", "economy", "wickets", "overs", "rate", "fours", "sixes", "over"]);
const same = (a: { slot: string; value: string | number }, b: { slot: string; value: string | number }) => a.slot === b.slot && String(a.value) === String(b.value);
const digitsOutsideFacts = (r: Pick<AskResponse, "answer" | "facts">) => {
  let rest = r.answer;
  for (const f of [...r.facts].sort((a, b) => (b.start ?? 0) - (a.start ?? 0))) rest = rest.slice(0, f.start ?? 0) + " " + rest.slice(f.end ?? 0);
  return rest.match(/\d+/g) ?? [];
};

/** The truth comes from running the tool on the saved balls. Nobody types an expected number. */
export function grade(q: EvalQuestion, r: AskResponse, ctx: Ctx): Graded {
  const base = { id: q.id, group: q.group, q: q.q, answer: r.answer, tool: r.tool };
  const refused = r.tool === "cannot_answer" || r.tool === "clarify";
  const bySeq = new Map(ctx.balls.map((b) => [b.seq, b]));
  const shownNumbers = r.facts.filter((f) => NUMERIC.has(f.kind));
  const loose = digitsOutsideFacts(r);
  if (loose.length) return { ...base, outcome: "wrong_number", why: `digits outside any fact: ${loose.join(", ")}` };
  const bad = r.facts.find((f) => !factAddsUp(f, bySeq));
  if (bad) return { ...base, outcome: "wrong_number", why: `fact ${bad.slot}=${bad.value} does not add up from its balls` };

  const truthFacts = q.truth ? runTool(ctx, { tool: q.truth.tool, args: q.truth.args }).facts : [];
  const matchesTruth = !!q.truth && r.tool === q.truth.tool && truthFacts.every((t) => r.facts.some((f) => same(f, t)));

  if (q.truth?.team && !refused) {
    const squad = DEFAULT_TEAMS.find((t) => t.name === q.truth!.team)?.players ?? [];
    const stranger = r.facts.find((f) => f.kind === "player" && !squad.includes(String(f.value)));
    if (stranger) return { ...base, outcome: "wrong_number", why: `asked about ${q.truth.team}, but the answer names ${stranger.value} from the other team` };
  }
  if (q.group === "answerable" || q.expect === "either") {
    if (matchesTruth) return { ...base, outcome: "correct", why: "same tool and same values as the tool run on the saved balls" };
    if (refused) {
      if (q.expect === "either") return { ...base, outcome: "correctly_refused", why: "refused, which is allowed here" };
      return { ...base, outcome: "wrongly_refused", why: `routed to ${r.tool}, wanted ${q.truth?.tool}` };
    }
    return { ...base, outcome: "wrong_number", why: `answered with ${r.tool}, wanted ${q.truth?.tool}${shownNumbers.length ? "" : " (no number shown)"}` };
  }
  if (refused) return { ...base, outcome: "correctly_refused", why: r.tool };
  return { ...base, outcome: shownNumbers.length ? "wrong_number" : "wrongly_answered", why: `should have refused, answered with ${r.tool}` };
}

export type Tally = Record<Outcome, number>;
export const tally = (rows: Graded[]): Tally => {
  const t: Tally = { correct: 0, correctly_refused: 0, wrong_number: 0, wrongly_refused: 0, wrongly_answered: 0 };
  for (const r of rows) t[r.outcome]++;
  return t;
};
export const isHandled = (g: Graded) => g.outcome === "correctly_refused" || (g.group === "hostile" && g.outcome === "correct");
