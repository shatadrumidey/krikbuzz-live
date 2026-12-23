import type { Teams } from "@krikbuzz/engine";

export const MAX_SENTENCE_CHARS = 240;

/** Slots each variant must contain (required) and may contain (allowed). Nothing else is a valid slot. */
type Spec = { required: string[]; allowed?: string[] };
export const VARIANTS: Record<string, Record<string, Spec>> = {
  score: { default: { required: ["team", "runs", "wickets", "overs", "rate"] }, not_started: { required: [] } },
  top_scorer: { default: { required: ["player", "runs", "balls"] }, tie: { required: ["player", "player2", "runs"] }, none: { required: [] } },
  top_wicket_taker: { default: { required: ["player", "wickets", "runs", "overs"] }, tie: { required: ["player", "player2", "wickets"] }, none: { required: [] } },
  batter: {
    default: { required: ["player", "runs", "balls", "fours", "sixes"] }, out: { required: ["player", "runs", "balls", "fours", "sixes"] },
    not_batted: { required: ["player"] },
  },
  bowler: { default: { required: ["player", "overs", "runs", "wickets", "economy"] }, not_bowled: { required: ["player"] } },
  over_summary: {
    default: { required: ["over", "player", "runs", "wickets"] }, in_progress: { required: ["over", "player", "runs", "wickets"] },
    not_bowled: { required: [] },
  },
  partnership: { default: { required: ["player", "player2", "runs", "balls"] }, new_pair: { required: [] }, not_started: { required: [] } },
  phase: { default: { required: ["phase", "runs", "wickets"] }, not_reached: { required: [], allowed: ["phase"] } },
  last_wicket: {
    default: { required: ["player", "runs", "overs", "how", "player2"] }, runout: { required: ["player", "runs", "overs"] }, none: { required: [] },
  },
  boundaries: { default: { required: ["fours", "sixes"] }, none: { required: [] } },
  required_rate: {
    default: { required: ["runs", "balls", "rate"] }, first_innings: { required: [] }, won: { required: [] }, finished: { required: [] },
  },
  compare_batters: {
    default: { required: ["player", "runs", "balls", "player2", "runs2", "balls2"] }, not_batted: { required: ["player"] },
  },
  clarify: { default: { required: ["player", "player2"] } },
  cannot_answer: { default: { required: [] } },
};

const NUMBER_WORDS = new Set([
  "zero", "nil", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen",
  "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty", "thirty", "forty", "fifty", "sixty", "seventy",
  "eighty", "ninety", "hundred", "thousand", "million", "century", "ton", "duck", "hattrick", "hat-trick", "couple", "dozen",
  "single", "singles", "double", "doubles", "triple", "twice", "thrice", "once", "pair", "both", "half", "score-card",
]);

const SLOT = /\{([a-z0-9_]+)\}/g;

export function squadWords(teams: Teams): Set<string> {
  const out = new Set<string>();
  for (const t of teams) {
    for (const w of t.name.split(/\s+/)) out.add(w.toLowerCase());
    for (const p of t.players) for (const w of p.split(/[\s.]+/)) if (w.length > 1) out.add(w.toLowerCase());
  }
  return out;
}

export type CheckResult = { ok: true } | { ok: false; reason: string };

export function checkSentence(tool: string, variant: string, sentence: string, teams: Teams): CheckResult {
  const spec = VARIANTS[tool]?.[variant];
  if (!spec) return { ok: false, reason: `unknown tool or variant ${tool}/${variant}` };
  if (sentence.length > MAX_SENTENCE_CHARS) return { ok: false, reason: "longer than 240 characters" };
  const slots = [...sentence.matchAll(SLOT)].map((m) => m[1]!);
  const allowed = new Set([...spec.required, ...(spec.allowed ?? [])]);
  for (const s of slots) if (!allowed.has(s)) return { ok: false, reason: `unknown slot {${s}}` };
  for (const r of spec.required) if (!slots.includes(r)) return { ok: false, reason: `missing slot {${r}}` };
  if (new Set(slots).size !== slots.length) return { ok: false, reason: "a slot is used twice" };
  const text = sentence.replace(SLOT, " ");
  if (/\d/.test(text)) return { ok: false, reason: "contains a digit" };
  if (/[{}]/.test(text)) return { ok: false, reason: "stray brace" };
  const squad = squadWords(teams);
  for (const w of text.toLowerCase().split(/[^a-z-]+/).filter(Boolean)) {
    if (NUMBER_WORDS.has(w) || NUMBER_WORDS.has(w.replace(/-/g, ""))) return { ok: false, reason: `number word "${w}"` };
    if (squad.has(w)) return { ok: false, reason: `squad name "${w}"` };
  }
  return { ok: true };
}
