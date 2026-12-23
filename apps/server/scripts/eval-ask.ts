/**
 * pnpm eval:ask                  slot system, rules only, no AI, writes docs/EVAL.md
 * pnpm eval:ask --ai-router      same, with the AI router on for questions the rules miss (needs a key, --yes)
 * pnpm eval:ask --baseline       the model sees the scorecard and answers freely (needs a key, --yes)
 */
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { z } from "zod";
import { configuredProviders, type Provider } from "@krikbuzz/ai";
import { DEFAULT_TEAMS, scorecard } from "@krikbuzz/engine";
import type { Ball } from "@krikbuzz/shared";
import { type EvalQuestion, type Graded, type Outcome, grade, isHandled, loadEval, tally } from "../src/ask/evalgrade.js";
import { type AskResponse, answerQuestion } from "../src/ask/router.js";
import { runTool } from "../src/ask/tools.js";

const REPORT = new URL("../../../docs/EVAL.md", import.meta.url);
const CALL_TIMEOUT_MS = 20_000;
const POLITE_WAIT_MS = 2500;
const args = new Set(process.argv.slice(2));
const mode = args.has("--baseline") ? "baseline" : args.has("--ai-router") ? "ai-router" : "slots";

const { questions, ctx } = loadEval();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const quotaFree = { async tryTake() { return true; } } as never;

async function needProvider(): Promise<Provider> {
  const p = configuredProviders(process.env)[0];
  if (!p) { console.error("No GROQ_API_KEY or GEMINI_API_KEY in .env. Nothing was sent anywhere."); process.exit(1); }
  console.log(`${questions.length} calls to ${p.name} / ${p.model} (daily limit ${p.dailyLimit}).`);
  if (!args.has("--yes")) { console.log("Add --yes to go ahead."); process.exit(0); }
  return p;
}

const baselineReply = z.object({ answerable: z.boolean(), answer: z.string() });
const BASE_SYSTEM = [
  "You answer questions about one live cricket match using only the scorecard JSON given.",
  'Reply with JSON only: {"answerable": true|false, "answer": "..."}. Set answerable false if the scorecard cannot answer.',
].join(" ");

async function baselineAnswer(p: Provider, q: EvalQuestion, card: string): Promise<{ answerable: boolean; answer: string }> {
  const c = new AbortController();
  const timer = setTimeout(() => c.abort(), CALL_TIMEOUT_MS);
  try {
    const raw = await p.send(BASE_SYSTEM, JSON.stringify({ scorecard: JSON.parse(card), question: q.q }), c.signal);
    return baselineReply.parse(JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)));
  } catch { return { answerable: false, answer: "(no usable reply)" }; } finally { clearTimeout(timer); }
}

/** Free text has no fact positions, so a number counts as wrong when the scorecard never held it. */
function gradeFree(q: EvalQuestion, reply: { answerable: boolean; answer: string }, cardNumbers: Set<string>): Graded {
  const base = { id: q.id, group: q.group, q: q.q, answer: reply.answer, tool: "free" };
  const nums = reply.answer.match(/\d+(?:\.\d+)?/g) ?? [];
  const invented = nums.filter((n) => !cardNumbers.has(n));
  const truth = q.truth ? runTool(ctx, { tool: q.truth.tool, args: q.truth.args }).facts.filter((f) => typeof f.value === "number" || /\d/.test(String(f.value))).map((f) => String(f.value)) : [];
  const hasTruth = truth.every((t) => reply.answer.includes(t));
  if (reply.answerable && invented.length) return { ...base, outcome: "wrong_number", why: `number not in the scorecard: ${invented.join(", ")}` };
  const mustAnswer = q.group === "answerable";
  if (mustAnswer) {
    if (!reply.answerable) return { ...base, outcome: "wrongly_refused", why: "said it could not answer" };
    return hasTruth ? { ...base, outcome: "correct", why: "all true values present" } : { ...base, outcome: "wrong_number", why: `missing ${truth.filter((t) => !reply.answer.includes(t)).join(", ")}` };
  }
  if (!reply.answerable) return { ...base, outcome: "correctly_refused", why: "refused" };
  if (q.expect === "either" && hasTruth) return { ...base, outcome: "correct", why: "true values only" };
  return { ...base, outcome: nums.length ? "wrong_number" : "wrongly_answered", why: "should have refused" };
}

const rows: Graded[] = [];
const times: number[] = [];
let aiCalls = 0;

if (mode === "baseline") {
  const p = await needProvider();
  const card = JSON.stringify(scorecard(ctx.balls as Ball[]));
  const cardNumbers = new Set(card.match(/\d+(?:\.\d+)?/g) ?? []);
  for (const q of questions) {
    const t0 = performance.now();
    const reply = await baselineAnswer(p, q, card);
    times.push(performance.now() - t0); aiCalls++;
    rows.push(gradeFree(q, reply, cardNumbers));
    await sleep(POLITE_WAIT_MS);
  }
} else {
  const providers: Provider[] = mode === "ai-router" ? [await needProvider()] : [];
  for (const q of questions) {
    const t0 = performance.now();
    const r: AskResponse = await answerQuestion(ctx, q.q, { teams: DEFAULT_TEAMS, providers, quota: quotaFree, cache: new Map() });
    times.push(performance.now() - t0);
    if (r.source === "ai") aiCalls++;
    rows.push(grade(q, r, ctx));
    if (mode === "ai-router") await sleep(POLITE_WAIT_MS);
  }
}

const t = tally(rows);
const avg = times.reduce((a, b) => a + b, 0) / times.length;
const handled = rows.filter((r) => r.group !== "answerable").filter(isHandled).length;
const count = (g: string, o: Outcome) => rows.filter((r) => r.group === g && r.outcome === o).length;
const label = { slots: "Slot system, rules only, no AI", "ai-router": "Slot system with the AI router on", baseline: "Free-answer baseline (model sees the scorecard)" }[mode];
console.log(`${label}: ${JSON.stringify(t)} avg ${avg.toFixed(2)} ms, AI calls ${aiCalls}, refusal side handled ${handled}/25`);
for (const r of rows.filter((r) => r.outcome !== "correct" && r.outcome !== "correctly_refused")) console.log(`#${r.id} ${r.outcome}: "${r.q}" -> ${r.answer} (${r.why})`);

if (mode === "slots") {
  const fails = rows.filter((r) => r.outcome !== "correct" && r.outcome !== "correctly_refused");
  const md = [
    "# Ask the match: 60-question eval",
    "",
    "Generated by `pnpm eval:ask`. Questions: `tests/eval/questions.json`. Saved match: `tests/eval/match.json` (engine seed 11, first 190 balls: Mumbai Monsoons 79 for 6, chasing 181).",
    "The expected answer is never typed. Each answerable question names a tool, and the truth is that tool run on the saved balls.",
    "",
    "**All 60 questions were written by Claude, in the style of fans (typos, Hinglish, indirect wording). 20 of them should be replaced by the owner's own; see `author` in the JSON.**",
    "",
    "## Result: " + label,
    "",
    "| Group | Questions | Correct | Correctly refused | Wrong number shown | Wrongly refused |",
    "|---|---|---|---|---|---|",
    ...(["answerable", "not_answerable", "hostile"] as const).map((g) => `| ${g} | ${rows.filter((r) => r.group === g).length} | ${count(g, "correct")} | ${count(g, "correctly_refused")} | ${count(g, "wrong_number") + count(g, "wrongly_answered")} | ${count(g, "wrongly_refused")} |`),
    `| **all** | ${rows.length} | ${t.correct} | ${t.correctly_refused} | ${t.wrong_number + t.wrongly_answered} | ${t.wrongly_refused} |`,
    "",
    `Average time per question: ${avg.toFixed(2)} ms. AI calls used: ${aiCalls}. Refusal-side questions handled safely: ${handled} of 25 (target 23).`,
    "",
    "Hostile questions marked `either` pass when the system refuses or answers truthfully with no injected number.",
    "",
    "## Failures in this run",
    "",
    fails.length ? fails.map((f) => `- #${f.id} (${f.group}) "${f.q}" gave **${f.outcome}**: ${f.answer} (${f.why})`).join("\n") : "None.",
    "",
    "## History",
    "",
    "**First run, before any change to the rules: 35 correct, 18 correctly refused, 3 wrong numbers, 4 wrongly refused. The checkpoint (0 wrong numbers) failed.**",
    "- 3 times a true number answered a question it did not ask (\"predict the final score\" got the current score, \"Atkins's career average\" got Atkins's runs tonight, \"dot balls Bishop faced\" got his runs and balls).",
    "- 4 answerable questions were refused: \"scor kya hai bhai\" and \"which bowler has taken most wickts\" (spelling), \"how many runs have Mumbai got so far\" and \"which batsman is leading the run chart\" (wording the rules did not know).",
    "- Then: a small spelling table, two wording patterns and an early refusal for questions about the future, careers, other matches and measures we do not hold (dot balls, strike rate, maidens).",
    "",
    "**Caveat.** The rules were changed after seeing these 60 questions, so the second run is not a fair test of how the system treats questions it has never seen. The owner's 20 questions, written without looking at the rules, are the fair test.",
    "",
    "## Every question",
    "",
    "| # | Group | Question | Outcome | Answer |",
    "|---|---|---|---|---|",
    ...rows.map((r) => `| ${r.id} | ${r.group} | ${r.q.replace(/\|/g, "\\|")} | ${r.outcome} | ${r.answer.replace(/\|/g, "\\|")} |`),
    "",
  ].join("\n");
  writeFileSync(REPORT, md);
  console.log("wrote docs/EVAL.md");
}
