import type { Teams } from "@krikbuzz/engine";
import { type NameMatch, findMentions } from "./names.js";
import type { Phase, ToolCall } from "./types.js";

const TYPOS: Record<string, string> = { scor: "score", scoar: "score", skor: "score", wickts: "wickets", wickes: "wickets", wikets: "wickets", wickt: "wicket", wiket: "wicket" };

export function normaliseQuestion(q: string): string {
  return q.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "").toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim()
    .split(" ").map((w) => TYPOS[w] ?? w).join(" ");
}

const test = (re: RegExp, q: string) => re.test(q);
const TOP_SCORER = /\b(top scorer|run chart|leading (batter|batsman|scorer)|highest scorer|top run ?scorer|most runs|highest score|leading run ?scorer|best batter|best batsman|who (has )?scored the most|sabse (zyada|jyada) (run|score))\b|सबसे (ज्यादा|ज़्यादा) रन/;
const WICKET_TAKER = /\b(most wickets|top wicket ?taker|highest wicket ?taker|leading wicket ?taker|wicket ?taker|who (has )?taken the most|who took the most|sabse (zyada|jyada) wickets?)\b|सबसे (ज्यादा|ज़्यादा) विकेट/;
const LAST_WICKET = /\b(last (batter|batsman|man|player) (to )?(get|got|is|was) out|last wicket|latest wicket|recent wicket|who got out|who is out|who was out|last man out|last out|last dismissal|kaun out|akhri wicket|aakhri wicket)\b/;
const OUT_WORDS = /\b(out|wickets?|dismissed|dismissal)\b/;
const FIRST_WORDS = /\b(first|1st|pehla|pehle)\b/;
const WHO = /\b(who|which|kaun)\b/;
const BOUNDARIES = /\b(fours|sixes|boundaries|boundary count|chauke|chauka|chhakke|chhakka|chakke|[46]s)\b/;
const REQUIRED = /\b(required rate|required run rate|req rate|rrr|asking rate|needs? to win|needed to win|runs needed|runs required|how many to win|runs to win|kitne chahiye|kitne run chahiye|jeetne ke liye)\b/;
const PARTNERSHIP = /\b(partnership|current pair|who is batting|who are batting|who is at the crease|who are at the crease|batting now|batting right now|kaun batting|kaun khel raha|stand between)\b/;
const PHASE = /\b(powerplay|power play|death overs?|middle overs?)\b/;
const OVER = /\b(last over|previous over|this over|current over|pichla over|aakhri over|over \d{1,2}|\d{1,2}(st|nd|rd|th) over)\b/;
const CURRENT_BOWLER = /\b(who is bowling|who s bowling|who bowled|current bowler|kaun bowling|kaun bowl)\b/;
const SCORE = /\b(score|scoreboard|run rate|runrate|kitne run|kitna score|score kya|kya score|how many overs|overs gone|overs left)\b/;
const NOT_SCORE = /\b(top|highest|most|best|zyada|jyada|required|need|needed|target|who|kaun|kisne|last|lowest)\b/;
const BOWLING_WORDS = /\b(bowl\w*|wickets?|economy|overs|figures|spell|conceded)\b/;
const HOW_MANY_RUNS = /\bhow many runs\b/;
/** Questions about other matches, careers, the future or measures the tools do not have. They are refused before any tool runs. */
const UNSUPPORTED = /\b(predict\w*|forecast|who will|will (win|lose|chase|score|get)|kaun jeet\w*|jeetega|jitega|career|lifetime|all time|average|strike rate|dot balls?|maidens?|last match|previous match|world cup|ipl|history|record)\b/;
const COMPARE = /\b(vs|versus|compare|comparison|or|and|better|than)\b/;

/** The one team a question names, by any word of its name. Naming both, or neither, gives none. */
function teamIn(teams: Teams, q: string): string | undefined {
  const found = teams.filter((t) => t.name.toLowerCase().split(" ").some((w) => w.length >= 4 && new RegExp(`\\b${w}s?\\b`).test(q)));
  return found.length === 1 ? found[0]!.name : undefined;
}

export type RuleOutcome = { calls: ToolCall[] };

const key = (c: ToolCall) => JSON.stringify(c);

/** Keyword rules. Zero or several different matches both mean "do not guess". */
export function matchRules(teams: Teams, question: string, lastBowler: string | null): RuleOutcome {
  const q = normaliseQuestion(question).replace(/\bfirst over\b/, "over 1");
  const mentions = findMentions(teams, question);
  const ambiguous = mentions.find((m): m is Extract<NameMatch, { kind: "ambiguous" }> => m.kind === "ambiguous");
  if (ambiguous) return { calls: [{ tool: "clarify", args: { names: ambiguous.names } }] };
  const names = mentions.flatMap((m) => (m.kind === "one" ? [m.name] : []));

  if (test(UNSUPPORTED, q)) return { calls: [{ tool: "cannot_answer", args: {} }] };

  const calls: ToolCall[] = [];
  const add = (c: ToolCall) => { if (!calls.some((x) => key(x) === key(c))) calls.push(c); };

  const team = teamIn(teams, q);
  const teamArg = team ? { team } : {};
  if (test(TOP_SCORER, q)) add({ tool: "top_scorer", args: teamArg });
  if (test(WICKET_TAKER, q)) add({ tool: "top_wicket_taker", args: teamArg });
  const overNo = q.match(/\bover (\d{1,2})\b/)?.[1] ?? q.match(/\b(\d{1,2})(?:st|nd|rd|th) over\b/)?.[1];
  const overArgs = { ...(overNo ? { over: Number(overNo) } : {}), ...(/\b(this|current) over\b/.test(q) ? { current: true } : {}) };
  // "first one out", or who got out in a particular over: the earliest wicket of that stretch
  const askedOut = OUT_WORDS.test(q) && (FIRST_WORDS.test(q) || (test(OVER, q) && WHO.test(q)));
  if (askedOut) add({ tool: "first_wicket", args: { ...overArgs, ...(test(OVER, q) ? { inOver: true } : {}), ...teamArg } });
  if (!askedOut && test(LAST_WICKET, q)) add({ tool: "last_wicket", args: {} });
  if (test(BOUNDARIES, q)) add({ tool: "boundaries", args: {} });
  if (test(REQUIRED, q)) add({ tool: "required_rate", args: {} });
  if (test(PARTNERSHIP, q)) add({ tool: "partnership", args: {} });
  const phase = q.match(/\b(powerplay|power play|death|middle)\b/)?.[1];
  if (test(PHASE, q) && phase) add({ tool: "phase", args: { phase: (phase.startsWith("power") ? "powerplay" : phase) as Phase } });
  if (!askedOut && test(OVER, q)) add({ tool: "over_summary", args: { ...overArgs, ...teamArg } });
  if (test(CURRENT_BOWLER, q) && !/\bover\b/.test(q) && lastBowler) add({ tool: "bowler", args: { name: lastBowler } });
  if (names.length === 0 && test(SCORE, q) && !test(NOT_SCORE, q)) add({ tool: "score", args: {} });

  if (calls.length === 0 && names.length === 0 && test(HOW_MANY_RUNS, q) && !test(NOT_SCORE, q)) add({ tool: "score", args: {} });

  if (names.length === 1) {
    add({ tool: test(BOWLING_WORDS, q) ? "bowler" : "batter", args: { name: names[0]! } });
  } else if (names.length === 2 && test(COMPARE, q)) {
    add({ tool: "compare_batters", args: { name: names[0]!, name2: names[1]! } });
  }
  return { calls };
}
