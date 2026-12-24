import { SUMMARY_SENTENCES, describeHighlights, pickHighlights, summarySeed } from "@krikbuzz/commentary";
import { forbiddenIn, squadWords } from "@krikbuzz/commentary";
import { DEFAULT_TEAMS, type EngineBall, scorecard } from "@krikbuzz/engine";
import type { Script, ScriptLine } from "./script.js";
import { spokenOvers, spokenOversWithUnit, spokenRuns, spokenScore, spokenWickets, words } from "./spoken.js";

export const SHOW_MIN_WORDS = 215;
export const SHOW_MAX_WORDS = 255;
const SEARCH_LIMIT = 120;
const POWERPLAY_LAST_OVER = 6;
const DEATH_FIRST_OVER = 16;

export type Ending =
  | { kind: "target"; need: number }
  | { kind: "won"; winner: string; margin: string }
  | { kind: "level" };

export type ShowFacts = {
  innings: 1 | 2; team: string; other: string; runs: number; wickets: number; legalBalls: number;
  top: Array<{ name: string; runs: number; balls: number }>;
  bowler: { name: string; wickets: number; runs: number; legalBalls: number };
  powerplay: { runs: number; wickets: number };
  fours: number; sixes: number; extras: number; firstWicketRuns: number | null;
  death: { runs: number; wickets: number } | null;
  ending: Ending;
};

const surname = (full: string) => full.split(/[\s.]+/).filter(Boolean).pop()!;

/** Everything the show says, taken from the innings' own balls. */
export function showFacts(inningsBalls: ReadonlyArray<EngineBall>): ShowFacts {
  const card = scorecard(inningsBalls).innings[0]!;
  const last = inningsBalls[inningsBalls.length - 1]!;
  const team = DEFAULT_TEAMS.find((t) => t.players.includes(last.striker))!;
  const other = DEFAULT_TEAMS.find((t) => t !== team)!;
  const top = [...card.batters].filter((b) => b.runs > 0).sort((a, b) => b.runs - a.runs || a.balls - b.balls).slice(0, 2).map((b) => ({ name: b.name, runs: b.runs, balls: b.balls }));
  const best = [...card.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0]!;
  const part = (lo: number, hi: number) => {
    const bs = inningsBalls.filter((b) => b.over >= lo && b.over <= hi);
    return bs.length ? { runs: bs.reduce((n, b) => n + b.runsBat + b.extras, 0), wickets: bs.filter((b) => b.wicket).length } : null;
  };
  let ending: Ending;
  if (card.innings === 1) ending = { kind: "target", need: card.total + 1 };
  else {
    const target = last.score.target ?? card.total + 1;
    if (card.total >= target) ending = { kind: "won", winner: team.name, margin: spokenWickets(10 - card.wickets) };
    else if (card.total === target - 1) ending = { kind: "level" };
    else ending = { kind: "won", winner: other.name, margin: spokenRuns(target - 1 - card.total) };
  }
  return {
    innings: card.innings, team: team.name, other: other.name, runs: card.total, wickets: card.wickets, legalBalls: card.legalBalls,
    top, bowler: { name: best.name, wickets: best.wickets, runs: best.runs, legalBalls: best.balls },
    powerplay: part(1, POWERPLAY_LAST_OVER) ?? { runs: 0, wickets: 0 }, death: part(DEATH_FIRST_OVER, 20), ending,
    fours: inningsBalls.filter((b) => b.runsBat === 4).length, sixes: inningsBalls.filter((b) => b.runsBat === 6).length,
    extras: card.extras.total, firstWicketRuns: card.fallOfWickets[0]?.runs ?? null,
  };
}

const L = (...lines: Array<[0 | 1, string]>): ScriptLine[] => lines.map(([speaker, text]) => ({ speaker, text }));
const REACTIONS = [
  "That changed the feel of the innings.", "Big moment, and everyone felt it.", "You could see the mood shift there.",
  "That is the kind of thing that decides matches.", "It left a mark on the whole innings.", "Nobody in the ground missed that moment.",
];

const INTRO: ScriptLine[][] = [
  L([0, "Welcome to the innings show. {team} finished on {score} after {overs}."], [1, "A lot to talk about, so let us start with the batting."]),
  L([0, "Here is the story of the innings. {team} ended on {score} after {overs}."], [1, "Plenty happened, and it all starts with the bat."]),
  L([0, "That is the innings done. {team} closed on {score} after {overs}."], [1, "Let us look at who made it happen, and who did not."]),
];
const BATTING_TWO: ScriptLine[][] = [
  L([0, "{b1} led the way with {b1runs}, from {b1balls}."], [1, "A strong innings. {b2} backed him up with {b2runs} off {b2balls}."]),
  L([0, "The top score belonged to {b1}, who made {b1runs} off {b1balls}."], [1, "{b2} was next, with {b2runs} from {b2balls}, and that mattered."]),
  L([0, "{b1} made the most, {b1runs} from {b1balls}, and the crowd loved it."], [1, "And {b2} added {b2runs} off {b2balls} at the other end, which kept things moving."]),
];
const BATTING_ONE: ScriptLine[][] = [
  L([0, "{b1} led the way with {b1runs}, from {b1balls}."], [1, "A strong innings, and nobody else came close to it."]),
  L([0, "The top score belonged to {b1}, who made {b1runs} off {b1balls}."], [1, "Everyone else struggled to stay in, so that mattered a lot."]),
];
const BOWLING_WICKETS: ScriptLine[][] = [
  L([1, "With the ball, {bowler} was the best, taking {bwk} for {bruns}."], [0, "A good spell, and the rest found it harder to match."]),
  L([1, "The pick of the bowlers was {bowler}, with {bwk} for {bruns}."], [0, "He gave the batters real problems, and kept his line."]),
  L([1, "{bowler} took {bwk} for {bruns}, and that was the best bowling of the innings."], [0, "Smart cricket, and it never let the batters settle."]),
];
const BOWLING_NONE: ScriptLine[][] = [
  L([1, "No bowler could take more than a wicket, and {bowler} was the tightest, giving only {bruns} in {bov}."], [0, "Good discipline, even without the reward."]),
  L([1, "The best figures belonged to {bowler}, who gave away {bruns} in {bov}."], [0, "He kept it tight, and that was about all anyone could do."]),
];
const POWERPLAY: ScriptLine[][] = [
  L([0, "Early on, the powerplay brought {pp}."], [1, "That set the tone, and the middle overs had to follow it."]),
  L([0, "The powerplay went to {pp}."], [1, "A start like that shapes everything that comes after."]),
];
const DEATH: ScriptLine[][] = [
  L([0, "The closing overs brought {dd}."], [1, "That is where an innings is won or lost."]),
  L([0, "At the end, the final overs gave {dd}."], [1, "You always want to finish strongly, and that is how it went."]),
];
const BOUNDARIES: ScriptLine[][] = [
  L([0, "The batters found the rope {fours} and cleared it {sixes}."], [1, "Boundaries decide close games, and these made a real difference."]),
  L([0, "In all, the innings had {fours} and {sixes}."], [1, "That is where the pressure comes off, and the bowlers feel it."]),
];
const EXTRAS: ScriptLine[][] = [
  L([1, "The bowlers also gave away {extras} in extras."], [0, "Those are free runs for the other side, and they add up."]),
  L([1, "Extras came to {extras}, which is never what a captain wants."], [0, "Each of those is a gift, and it shows."]),
];
const FIRST_WICKET: ScriptLine[][] = [
  L([0, "The first wicket fell with the score on {fow}."], [1, "How a side starts tells you a lot about how it will finish."]),
  L([0, "The opening breakthrough came at {fow}."], [1, "Early wickets change how the whole innings is played."]),
];
const ENDING_TARGET: ScriptLine[][] = [
  L([0, "{other} now need {need} to win, so it all comes down to the chase."], [1, "It will not be easy, but it can be done. Back soon with the second innings."]),
  L([0, "That sets a target. {other} need {need} to win."], [1, "Every ball will matter now. We will be back when the chase is over."]),
];
const ENDING_WON: ScriptLine[][] = [
  L([0, "And that is the match. {winner} won by {margin}."], [1, "A fine finish, and a fair result. Thanks for listening."]),
  L([0, "It is over, and {winner} won by {margin}."], [1, "Well played to everyone out there. Thanks for listening."]),
];
const ENDING_LEVEL: ScriptLine[][] = [
  L([0, "And that is the match. The scores finished level."], [1, "Nobody could split them in the end. Thanks for listening."]),
  L([0, "It is over, and the scores finished level."], [1, "A fair result for a closely fought game. Thanks for listening."]),
];

const SLOT = /\{(\w+)\}/g;
const ALLOWED = new Set(["team", "other", "score", "overs", "b1", "b1runs", "b1balls", "b2", "b2runs", "b2balls", "bowler", "bwk", "bruns", "bov", "pp", "dd", "need", "winner", "margin", "fours", "sixes", "extras", "fow"]);
const squad = squadWords(DEFAULT_TEAMS);

export const ALL_SECTIONS = [INTRO, BATTING_TWO, BATTING_ONE, BOWLING_WICKETS, BOWLING_NONE, POWERPLAY, BOUNDARIES, EXTRAS, FIRST_WICKET, DEATH, ENDING_TARGET, ENDING_WON, ENDING_LEVEL];

/** Null when fine. Same rule as every other line: no digit, number word or squad name outside a slot, and no tags. */
export function checkShowTemplate(lines: ScriptLine[]): string | null {
  for (const l of lines) {
    for (const m of l.text.matchAll(SLOT)) if (!ALLOWED.has(m[1]!)) return `unknown slot {${m[1]}}`;
    if (/[[\]<>]/.test(l.text)) return "tags are not used in the show";
    const bad = forbiddenIn(l.text.replace(SLOT, " "), squad);
    if (bad) return bad;
  }
  return null;
}
for (const reaction of REACTIONS) if (forbiddenIn(reaction, squad)) throw new Error(`bad reaction: ${reaction}`);

const hash = (text: string) => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 11);
const wordCount = (lines: ScriptLine[]) => lines.map((l) => l.text).join(" ").split(/\s+/).filter(Boolean).length;

function slotValues(f: ShowFacts): Record<string, string> {
  const [b1, b2] = f.top;
  return {
    team: f.team, other: f.other, score: spokenScore(f.runs, f.wickets), overs: spokenOversWithUnit(f.legalBalls),
    b1: b1 ? surname(b1.name) : "", b1runs: b1 ? spokenRuns(b1.runs) : "", b1balls: b1 ? `${words(b1.balls)} ${b1.balls === 1 ? "ball" : "balls"}` : "",
    b2: b2 ? surname(b2.name) : "", b2runs: b2 ? spokenRuns(b2.runs) : "", b2balls: b2 ? `${words(b2.balls)} ${b2.balls === 1 ? "ball" : "balls"}` : "",
    bowler: surname(f.bowler.name), bwk: spokenWickets(f.bowler.wickets), bruns: spokenRuns(f.bowler.runs), bov: spokenOversWithUnit(f.bowler.legalBalls),
    pp: spokenScore(f.powerplay.runs, f.powerplay.wickets), dd: f.death ? spokenScore(f.death.runs, f.death.wickets) : "",
    fours: `${words(f.fours)} ${f.fours === 1 ? "four" : "fours"}`, sixes: `${words(f.sixes)} ${f.sixes === 1 ? "six" : "sixes"}`, extras: spokenRuns(f.extras), fow: f.firstWicketRuns === null ? "" : spokenRuns(f.firstWicketRuns),
    need: spokenRuns(f.ending.kind === "target" ? f.ending.need : 0), winner: f.ending.kind === "won" ? f.ending.winner : "", margin: f.ending.kind === "won" ? f.ending.margin : "",
  };
}

const capitalise = (t: string) => t.replace(/(^|[.!?]\s+)([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());

/**
 * The 90-second show for one innings: the facts, then the three highlights each followed by a reaction, then the ending.
 * Optional sections (boundaries, extras, first wicket) are switched on and off while the search looks for 215 to 255 words,
 * which is about 90 seconds at the voices' pace. Attempt 3 starts the search from a different place.
 */
export function showScript(f: ShowFacts, highlights: string[], seed: string, attempt: number): Script | null {
  const values = slotValues(f);
  const ending = f.ending.kind === "target" ? ENDING_TARGET : f.ending.kind === "won" ? ENDING_WON : ENDING_LEVEL;
  const required = [INTRO, f.top.length >= 2 ? BATTING_TWO : BATTING_ONE, f.bowler.wickets > 0 ? BOWLING_WICKETS : BOWLING_NONE, POWERPLAY];
  const optional = [BOUNDARIES, EXTRAS, ...(f.firstWicketRuns === null ? [] : [FIRST_WICKET])];
  const start = hash(seed) + (attempt >= 3 ? 17 : 0);
  for (let step = 0; step < SEARCH_LIMIT; step++) {
    const pick = (variants: ScriptLine[][], salt: number) => variants[(start + step * (salt + 3) + salt * 5) % variants.length]!;
    const lines: ScriptLine[] = [...required.flatMap((s, i) => pick(s, i))];
    optional.forEach((s, i) => { if (((step + hash(seed)) >> i) & 1) lines.push(...pick(s, 10 + i)); });
    highlights.forEach((h, i) => {
      lines.push({ speaker: 0, text: h }, { speaker: 1, text: REACTIONS[(start + step + i * 2) % REACTIONS.length]! });
    });
    if (f.death) lines.push(...pick(DEATH, 20));
    lines.push(...pick(ending, 9));
    const filled = lines.map((l) => ({ speaker: l.speaker, text: capitalise(l.text.replace(SLOT, (_, k: string) => values[k] ?? "")) }));
    const n = wordCount(filled);
    if (n >= SHOW_MIN_WORDS && n <= SHOW_MAX_WORDS) {
      return { template: `show:${step}`, lines: filled, spoken: filled.map((l) => l.text).join(" ").replace(/\s+/g, " ").trim() };
    }
  }
  return null;
}

/** Everything needed to make or check an innings' show from its balls. */
export function showFor(inningsBalls: ReadonlyArray<EngineBall>, matchId: string, runId: number, attempt: number): Script | null {
  const f = showFacts(inningsBalls);
  const highlights = describeHighlights(pickHighlights(inningsBalls), summarySeed(matchId, runId, f.innings), "surname", words);
  return showScript(f, highlights, `${matchId}:${runId}:${f.innings}`, attempt);
}

export { SUMMARY_SENTENCES, spokenOvers };
