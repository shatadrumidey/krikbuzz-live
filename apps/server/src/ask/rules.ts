import type { Teams } from "@krikbuzz/engine";
import { type NameMatch, findMentions } from "./names.js";
import type { Phase, ToolCall } from "./types.js";

export function normaliseQuestion(q: string): string {
  return q.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "").toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();
}

const test = (re: RegExp, q: string) => re.test(q);
const TOP_SCORER = /\b(top scorer|highest scorer|top run ?scorer|most runs|highest score|leading run ?scorer|best batter|best batsman|who (has )?scored the most|sabse (zyada|jyada) (run|score))\b|सबसे (ज्यादा|ज़्यादा) रन/;
const WICKET_TAKER = /\b(most wickets|top wicket ?taker|highest wicket ?taker|leading wicket ?taker|wicket ?taker|who (has )?taken the most|who took the most|sabse (zyada|jyada) wicket)\b|सबसे (ज्यादा|ज़्यादा) विकेट/;
const LAST_WICKET = /\b(last wicket|latest wicket|recent wicket|who got out|who is out|who was out|last man out|last out|last dismissal|kaun out|akhri wicket|aakhri wicket)\b/;
const BOUNDARIES = /\b(fours|sixes|boundaries|boundary count|chauke|chauka|chhakke|chhakka|chakke|[46]s)\b/;
const REQUIRED = /\b(required rate|required run rate|req rate|rrr|asking rate|needs? to win|needed to win|runs needed|runs required|how many to win|runs to win|kitne chahiye|kitne run chahiye|jeetne ke liye)\b/;
const PARTNERSHIP = /\b(partnership|current pair|who is batting|who are batting|who is at the crease|who are at the crease|batting now|batting right now|kaun batting|kaun khel raha|stand between)\b/;
const PHASE = /\b(powerplay|power play|death overs?|middle overs?)\b/;
const OVER = /\b(last over|previous over|this over|current over|pichla over|aakhri over|over \d{1,2})\b/;
const CURRENT_BOWLER = /\b(who is bowling|who s bowling|who bowled|current bowler|kaun bowling|kaun bowl)\b/;
const SCORE = /\b(score|scoreboard|run rate|runrate|kitne run|kitna score|score kya|kya score|how many overs|overs gone|overs left)\b/;
const NOT_SCORE = /\b(top|highest|most|best|zyada|jyada|required|need|needed|target|who|kaun|kisne|last|lowest)\b/;
const BOWLING_WORDS = /\b(bowl\w*|wickets?|economy|overs|figures|spell|conceded)\b/;
const COMPARE = /\b(vs|versus|compare|comparison|or|and|better|than)\b/;

export type RuleOutcome = { calls: ToolCall[] };

const key = (c: ToolCall) => JSON.stringify(c);

/** Keyword rules. Zero or several different matches both mean "do not guess". */
export function matchRules(teams: Teams, question: string, lastBowler: string | null): RuleOutcome {
  const q = normaliseQuestion(question);
  const mentions = findMentions(teams, question);
  const ambiguous = mentions.find((m): m is Extract<NameMatch, { kind: "ambiguous" }> => m.kind === "ambiguous");
  if (ambiguous) return { calls: [{ tool: "clarify", args: { names: ambiguous.names } }] };
  const names = mentions.flatMap((m) => (m.kind === "one" ? [m.name] : []));

  const calls: ToolCall[] = [];
  const add = (c: ToolCall) => { if (!calls.some((x) => key(x) === key(c))) calls.push(c); };

  if (test(TOP_SCORER, q)) add({ tool: "top_scorer", args: {} });
  if (test(WICKET_TAKER, q)) add({ tool: "top_wicket_taker", args: {} });
  if (test(LAST_WICKET, q)) add({ tool: "last_wicket", args: {} });
  if (test(BOUNDARIES, q)) add({ tool: "boundaries", args: {} });
  if (test(REQUIRED, q)) add({ tool: "required_rate", args: {} });
  if (test(PARTNERSHIP, q)) add({ tool: "partnership", args: {} });
  const phase = q.match(/\b(powerplay|power play|death|middle)\b/)?.[1];
  if (test(PHASE, q) && phase) add({ tool: "phase", args: { phase: (phase.startsWith("power") ? "powerplay" : phase) as Phase } });
  if (test(OVER, q)) {
    const n = q.match(/\bover (\d{1,2})\b/)?.[1];
    add({ tool: "over_summary", args: n ? { over: Number(n) } : {} });
  }
  if (test(CURRENT_BOWLER, q) && !/\bover\b/.test(q) && lastBowler) add({ tool: "bowler", args: { name: lastBowler } });
  if (names.length === 0 && test(SCORE, q) && !test(NOT_SCORE, q)) add({ tool: "score", args: {} });

  if (names.length === 1) {
    add({ tool: test(BOWLING_WORDS, q) ? "bowler" : "batter", args: { name: names[0]! } });
  } else if (names.length === 2 && test(COMPARE, q)) {
    add({ tool: "compare_batters", args: { name: names[0]!, name2: names[1]! } });
  }
  return { calls };
}
