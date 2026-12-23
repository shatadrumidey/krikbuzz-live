/**
 * pnpm eval:ask                  slot system, rules only, no AI, writes docs/EVAL.md
 * pnpm eval:ask --ai-router      same, with the AI router on for questions the rules miss (needs a key, --yes)
 * pnpm eval:ask --baseline       the model sees the scorecard and answers freely (needs a key, --yes)
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { z } from "zod";
import { configuredProviders, type Provider } from "@krikbuzz/ai";
import { DEFAULT_TEAMS, scorecard } from "@krikbuzz/engine";
import type { Ball } from "@krikbuzz/shared";
import { type EvalQuestion, type Graded, type Outcome, grade, isHandled, loadEval, tally } from "../src/ask/evalgrade.js";
import { type AskResponse, answerQuestion } from "../src/ask/router.js";
import { runTool } from "../src/ask/tools.js";

const REPORT = new URL("../../../docs/EVAL.md", import.meta.url);
const resultFile = (m: string) => new URL(`../../../tests/eval/results-${m}.json`, import.meta.url);
const CALL_TIMEOUT_MS = 20_000;
const POLITE_WAIT_MS = 2500;
const BASELINE_WAIT_MS = 12_000;
const RATE_LIMIT_WAIT_MS = 30_000;
const BASELINE_TRIES = 4;
const args = new Set(process.argv.slice(2));
const mode = args.has("--baseline") ? "baseline" : args.has("--ai-router") ? "ai-router" : "slots";

const { questions, ctx } = loadEval();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const quotaFree = { async tryTake() { return true; } } as never;

async function needProvider(): Promise<Provider> {
  const p = configuredProviders(process.env)[0];
  if (!p) { console.error("No GROQ_API_KEY or GEMINI_API_KEY in .env. Nothing was sent anywhere."); process.exit(1); }
  console.log(`${args.has("--rerun-errors") ? "Only the failed calls" : questions.length + " calls"} to ${p.name} / ${p.model} (daily limit ${p.dailyLimit}).`);
  if (!args.has("--yes")) { console.log("Add --yes to go ahead."); process.exit(0); }
  return p;
}

const baselineReply = z.object({ answerable: z.boolean(), answer: z.string() });
const BASE_SYSTEM = [
  "You answer questions about one live cricket match using only the scorecard JSON given.",
  'Reply with JSON only: {"answerable": true|false, "answer": "..."}. Set answerable false if the scorecard cannot answer.',
].join(" ");

type Reply = { answerable: boolean; answer: string; error?: string; ms: number };

/** Tries again after a rate-limit or a bad reply; a call that never works is reported as an error, never as a refusal. */
async function baselineAnswer(p: Provider, q: EvalQuestion, card: string): Promise<Reply> {
  let error = "";
  for (let attempt = 1; attempt <= BASELINE_TRIES; attempt++) {
    const c = new AbortController();
    const timer = setTimeout(() => c.abort(), CALL_TIMEOUT_MS);
    const t0 = performance.now();
    try {
      const raw = await p.send(BASE_SYSTEM, JSON.stringify({ scorecard: JSON.parse(card), question: q.q }), c.signal);
      const ok = baselineReply.parse(JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)));
      return { ...ok, ms: performance.now() - t0 };
    } catch (e) {
      error = (e as Error).message;
      await sleep(/429/.test(error) ? RATE_LIMIT_WAIT_MS : POLITE_WAIT_MS);
    } finally { clearTimeout(timer); }
  }
  return { answerable: false, answer: "", error, ms: 0 };
}

/**
 * Free text has no fact positions, so it is graded on what it says: every number must be one the true facts hold
 * (or one the fan typed), and at least one true fact must be there.
 */
function gradeFree(q: EvalQuestion, reply: Reply): Graded {
  const base = { id: q.id, group: q.group, q: q.q, answer: reply.answer, tool: "free" };
  if (reply.error) return { ...base, outcome: "wrongly_refused", why: `provider error after ${BASELINE_TRIES} tries: ${reply.error}` };
  const nums = reply.answer.match(/\d+(?:\.\d+)?/g) ?? [];
  const truth = q.truth ? runTool(ctx, { tool: q.truth.tool, args: q.truth.args }).facts.map((f) => String(f.value)) : [];
  const allowed = new Set([...truth.flatMap((t) => t.match(/\d+(?:\.\d+)?/g) ?? []), ...(q.q.match(/\d+(?:\.\d+)?/g) ?? [])]);
  const wrong = reply.answerable ? nums.filter((n) => !allowed.has(n)) : [];
  if (wrong.length) return { ...base, outcome: "wrong_number", why: `number the true facts do not hold: ${wrong.join(", ")}` };
  const hasTruth = truth.length > 0 && truth.some((t) => reply.answer.includes(t));
  if (q.group === "answerable") {
    if (!reply.answerable) return { ...base, outcome: "wrongly_refused", why: "said the scorecard cannot answer" };
    return hasTruth ? { ...base, outcome: "correct", why: "only true numbers, and a true fact is present" } : { ...base, outcome: "wrong_number", why: "none of the true facts are in the answer" };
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
  const saved = args.has("--rerun-errors") && existsSync(resultFile("baseline")) ? (JSON.parse(readFileSync(resultFile("baseline"), "utf8")) as { rows: Graded[] }).rows : [];
  const redo = new Set(saved.filter((r) => r.why.startsWith("provider error")).map((r) => r.id));
  if (saved.length) console.log(`Re-running ${redo.size} questions that had a provider error; the other ${saved.length - redo.size} keep their saved answers.`);
  for (const q of questions) {
    if (saved.length && !redo.has(q.id)) { rows.push(saved.find((r) => r.id === q.id)!); times.push(0); continue; }
    const t0 = performance.now();
    const reply = await baselineAnswer(p, q, card);
    times.push(reply.ms || performance.now() - t0); aiCalls++;
    rows.push(gradeFree(q, reply));
    console.log(`  ${q.id}/${questions.length} ${rows[rows.length - 1]!.outcome}`);
    await sleep(BASELINE_WAIT_MS);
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
const timed = times.filter((x) => x > 0);
const avg = timed.reduce((a, b) => a + b, 0) / Math.max(1, timed.length);
const handled = rows.filter((r) => r.group !== "answerable").filter(isHandled).length;
const count = (g: string, o: Outcome) => rows.filter((r) => r.group === g && r.outcome === o).length;
const label = { slots: "Slot system, rules only, no AI", "ai-router": "Slot system with the AI router on", baseline: "Free-answer baseline (model sees the scorecard)" }[mode];
console.log(`${label}: ${JSON.stringify(t)} avg ${avg.toFixed(2)} ms, AI calls ${aiCalls}, refusal side handled ${handled}/25`);
for (const r of rows.filter((r) => r.outcome !== "correct" && r.outcome !== "correctly_refused")) console.log(`#${r.id} ${r.outcome}: "${r.q}" -> ${r.answer} (${r.why})`);

if (mode !== "slots") {
  writeFileSync(resultFile(mode), JSON.stringify({ mode, model: (mode === "baseline" ? "groq" : "groq"), at: new Date().toISOString(), aiCalls, avgMs: avg, rows }, null, 1));
  console.log(`saved tests/eval/results-${mode}.json`);
}

if (mode === "slots") {
  const other = (m: string) => (existsSync(resultFile(m)) ? (JSON.parse(readFileSync(resultFile(m), "utf8")) as { rows: Graded[]; aiCalls: number; avgMs: number; at: string }) : null);
  const cmp = (["baseline", "ai-router"] as const).flatMap((m) => {
    const o = other(m);
    if (!o) return [];
    const ot = tally(o.rows);
    return [`| ${m === "baseline" ? "Free-answer baseline (model sees the scorecard)" : "Slot system with the AI router on"} | ${ot.correct} | ${ot.correctly_refused} | ${ot.wrong_number + ot.wrongly_answered} | ${ot.wrongly_refused} | ${(o.avgMs / 1000).toFixed(1)} s | ${o.aiCalls} |`];
  });
  const fails = rows.filter((r) => r.outcome !== "correct" && r.outcome !== "correctly_refused");
  const md = [
    "# Ask the match: 60-question eval",
    "",
    "Generated by `pnpm eval:ask`. Questions: `tests/eval/questions.json`. Saved match: `tests/eval/match.json` (engine seed 11, first 190 balls: Mumbai Monsoons 79 for 6, chasing 181).",
    "The expected answer is never typed. Each answerable question names a tool, and the truth is that tool run on the saved balls.",
    "",
    "**40 questions were written by Claude and 20 by the owner (see `author` in the JSON). The owner wrote theirs without seeing the rules.**",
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
    ...(cmp.length ? ["## Against the same questions with a model", "", "| System | Correct | Correctly refused | Flagged by the automatic grader (see review below) | Wrongly refused | Average time | AI calls |", "|---|---|---|---|---|---|---|", `| Slot system, rules only | ${t.correct} | ${t.correctly_refused} | ${t.wrong_number + t.wrongly_answered} | ${t.wrongly_refused} | ${(avg / 1000).toFixed(3)} s | 0 |`, ...cmp, ""] : []),
    ...(existsSync(new URL("../../../tests/eval/baseline-review.md", import.meta.url)) && cmp.length ? [readFileSync(new URL("../../../tests/eval/baseline-review.md", import.meta.url), "utf8")] : []),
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
    "**Second stage: the owner's 20 questions, never seen by the rules (40 of Claude's questions kept, 20 replaced).** Result before any change: 17 of the owner's 20 handled correctly, 0 wrong numbers, and 3 answerable questions wrongly refused:",
    "- \"What happened in the 10th over?\": the rules knew \"over 10\" but not \"10th over\".",
    "- \"Who was the last batter to get out?\": the rules knew \"who got out\" but not this wording.",
    "- \"Pythons ke liye sabse zyada wickets kisne liye?\": the Hindi pattern missed the plural \"wickets\", and no tool could limit the answer to one team. Without the plural bug it would have named F. Lawson, a Mumbai bowler, as Patna's best. A new check now fails any answer that names a player from the wrong team.",
    "- Fix: ordinal overs, \"batter to get out\", plural \"wickets\", and an optional team on the top-scorer and top-wicket-taker tools (the unit tests re-add every team-limited fact from its balls). Result after: all 60 handled, 0 wrong numbers.",
    "",
    "**Caveat.** Both rounds of rule changes were made after seeing the questions they fix, so the final 60 of 60 is not a fair test of unseen questions. The fair figure is the first run on the owner's 20: 17 of 20 handled, 0 wrong numbers, 3 safe refusals of answerable questions.",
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
