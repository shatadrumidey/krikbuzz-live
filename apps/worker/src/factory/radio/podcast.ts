import { type Highlight, forbiddenIn, pickHighlights, slotsFor, squadWords } from "@krikbuzz/commentary";
import { DEFAULT_TEAMS, type EngineBall, scorecard } from "@krikbuzz/engine";
import type { Script, ScriptLine } from "./script.js";
import { spokenOversWithUnit, spokenRuns, spokenScore, spokenWickets, words } from "./spoken.js";

export const SHOW_MIN_WORDS = 165;
export const SHOW_MAX_WORDS = 215;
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
  fours: number; sixes: number; firstWicketRuns: number | null;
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
    firstWicketRuns: card.fallOfWickets[0]?.runs ?? null,
  };
}

const L = (...lines: Array<[0 | 1, string]>): ScriptLine[] => lines.map(([speaker, text]) => ({ speaker, text }));

const INTRO: ScriptLine[][] = [
  L([0, "[happy] Hello, hello, and welcome back to the innings show! {team} are done batting, and what a story it was."], [1, "[happy] It really was! {score} after {overs}. Let's talk about how they got there."]),
  L([0, "[excited] And that's the innings! {team} close on {score} after {overs}. [[wow]]"], [1, "[happy] Go on then, take us through it. Where did it all start?"]),
  L([0, "[happy] Well, that was a ride! Welcome to the innings show, everyone."], [1, "[excited] It was! {team} ended on {score} after {overs}. Let's get into it."]),
];
const BATTING_TWO: ScriptLine[][] = [
  L([0, "[excited] It all begins with {b1}! {b1runs} from {b1balls}, in **complete** control."], [1, "[happy] And {b2} stuck around as well, {b2runs} off {b2balls}. Those batters made the difference."]),
  L([0, "[excited] The top score was {b1}, with {b1runs} off {b1balls}! Lovely to watch. [[yeah]]"], [1, "[happy] Oh, absolutely. And {b2} was right there, {b2runs} from {b2balls}, keeping the board ticking."]),
  L([0, "[happy] {b1} was the star, no question. {b1runs} off {b1balls}!"], [1, "[excited] No question at all! {b2} gave **great** support as well, {b2runs} off {b2balls}."]),
];
const BATTING_ONE: ScriptLine[][] = [
  L([0, "[excited] It all begins with {b1}! {b1runs} from {b1balls}, and nobody else got close. [[wow]]"], [1, "[happy] A proper innings, carrying the **whole** side."]),
  L([0, "[happy] {b1} was the star, no question. {b1runs} off {b1balls}!"], [1, "[happy] And everyone else struggled to stay in, which makes it even more impressive."]),
];
const BOWLING_WICKETS: ScriptLine[][] = [
  L([1, "[happy] But the bowling deserves a mention as well. {bowler} finished with {bwk} for {bruns}!"], [0, "[excited] What a spell! The batters just couldn't work {bowler} out. [[right]]"]),
  L([0, "[happy] And with the ball? {bowler}, with {bwk} for {bruns}."], [1, "[excited] Superb! Great line, great length, and the wickets came."]),
  L([1, "[excited] Can we talk about {bowler}? {bwk} for {bruns}!"], [0, "[happy] We can, and we should! A brilliant spell. [[yeah]]"]),
];
const BOWLING_NONE: ScriptLine[][] = [
  L([1, "[happy] No bowler got more than a wicket, but {bowler} was the tightest, {bruns} in {bov}."], [0, "[happy] That's real discipline! Even when wickets don't come, you can squeeze the batters."]),
  L([0, "[happy] With the ball, the best figures were {bowler}'s, just {bruns} in {bov}."], [1, "[happy] Tight, tight bowling! Not a lot to hit, and that matters."]),
];
const POWERPLAY: ScriptLine[][] = [
  L([0, "[happy] The powerplay went for {pp}, and that set the tone!"], [1, "[happy] It did. A start like that shapes everything after it."]),
  L([0, "[happy] Early on, the powerplay brought {pp}."], [1, "[excited] And the middle overs had to follow that. No easy job!"]),
];
const BOUNDARIES: ScriptLine[][] = [
  L([0, "[excited] And the boundaries! {fours} and {sixes} in the innings!"], [1, "[excited] Each of those sent the crowd roaring. [[yeah]]"]),
  L([0, "[happy] They found the rope {fours} and cleared it {sixes}!"], [1, "[happy] That's how the pressure comes off the batters, and lands on the bowlers."]),
];
const FIRST_WICKET: ScriptLine[][] = [
  L([0, "[dramatic] The first wicket fell with {fow} on the board!"], [1, "[happy] Early breakthroughs change everything. The whole innings had to be rebuilt."]),
  L([0, "[surprised] And remember when the first wicket fell, with {fow} on the board?"], [1, "[happy] I do! That moment changed the way the innings was played."]),
];
const DEATH: ScriptLine[][] = [
  L([0, "[excited] And the final overs brought {dd}!"], [1, "[happy] That's where innings are decided, and everyone knew it."]),
  L([0, "[happy] They finished with {dd} in the closing overs."], [1, "[excited] You always want a strong finish, and they went for it."]),
];
const ENDING_TARGET: ScriptLine[][] = [
  L([0, "[excited] So {other} need {need} to win! It's all down to the chase now."], [1, "[excited] **Every** ball is going to matter. We'll be right back for the second innings!"]),
  L([0, "[excited] That sets the target! {other} need {need} to win."], [1, "[happy] This is going to be fun. Stay with us for the chase!"]),
];
const ENDING_WON: ScriptLine[][] = [
  L([0, "[excited] And that's the match! {winner} win by {margin}!"], [1, "[happy] What a finish, and well played to everyone. Thanks for listening!"]),
  L([0, "[excited] It's all over, and {winner} win by {margin}!"], [1, "[happy] A fantastic game. Thanks so much for listening!"]),
];
const ENDING_LEVEL: ScriptLine[][] = [
  L([0, "[surprised] And that's the match! The scores finished level!"], [1, "[excited] Can you believe it? Nobody could split them. Thanks for listening!"]),
  L([0, "[surprised] It's all over, and the scores finished level!"], [1, "[excited] Unbelievable! What a game. Thanks for listening!"]),
];

/** Each highlight is a short exchange: the host says what happened, the expert answers. Slots come from slotsFor. */
export const HIGHLIGHTS: Record<Highlight["kind"], ScriptLine[][]> = {
  over: [
    L([0, "[excited] And then came over {over}! {bowler} went for {runs}, and the whole ground felt it!"], [1, "[happy] Oh, that over changed the mood completely. [[yeah]]"]),
    L([0, "[excited] Ooh, over {over}! {bowler} gave away {runs}, the most of the innings!"], [1, "[happy] You could feel it. Everything was suddenly going the batters' way."]),
    L([0, "[surprised] Do you remember over {over}? {runs} off {bowler}!"], [1, "[excited] How could anyone forget! That was the over of the innings."]),
  ],
  partnership: [
    L([0, "[happy] The partnership that mattered was {batter1} and {batter2}, {runs} together in {balls}!"], [1, "[excited] That's what held the innings together. Brilliant batting!"]),
    L([0, "[excited] {batter1} and {batter2} put on {runs} together, from just {balls}! [[wow]]"], [1, "[happy] What a stand. Neither of them wanted to give it away."]),
    L([0, "[happy] And the best stand? {batter1} and {batter2}, {runs} from {balls}."], [1, "[excited] That's the partnership the innings was built on, no doubt about it."]),
  ],
  wicket: [
    L([0, "[dramatic] And then the big wicket! {batter}, gone for {runs} off {balls}, {how}!"], [1, "[surprised] Oh, that hurt. Just when they looked set. [[oh no]]"]),
    L([0, "[dramatic] Then came the moment everyone dreaded. {batter} made {runs} off {balls} before {how}."], [1, "[happy] That was a big blow, and you could see it."]),
    L([0, "[surprised] Can you believe {batter} went? {runs} off {balls}, before {how}!"], [1, "[dramatic] A big wicket, and the whole innings felt it."]),
  ],
};

const SLOT = /\{(\w+)\}/g;
const SHOW_SLOTS = ["team", "other", "score", "overs", "b1", "b1runs", "b1balls", "b2", "b2runs", "b2balls", "bowler", "bwk", "bruns", "bov", "pp", "dd", "need", "winner", "margin", "fours", "sixes", "fow"];
const HIGHLIGHT_SLOTS: Record<Highlight["kind"], string[]> = {
  over: ["over", "runs", "bowler"],
  partnership: ["batter1", "batter2", "runs", "balls"],
  wicket: ["batter", "runs", "balls", "how"],
};
const EMOTIONS = new Set(["happy", "excited", "dramatic", "surprised", "none"]);
const REACTION_WORDS = new Set(["yeah", "wow", "right", "oh no", "oh wow", "haha"]);
const squad = squadWords(DEFAULT_TEAMS);

export const ALL_SECTIONS = [INTRO, BATTING_TWO, BATTING_ONE, BOWLING_WICKETS, BOWLING_NONE, POWERPLAY, BOUNDARIES, FIRST_WICKET, DEATH, ENDING_TARGET, ENDING_WON, ENDING_LEVEL];

const TAGS = /\[(\w+)\]/g;
const REACTIONS = /\[\[([^\]]*)\]\]/g;
const STRESS = /\*\*([^*]+)\*\*/g;
/** What is actually said: no emotion tags, reactions or stress marks. This is what the numbers and names are checked against. */
export const spokenOf = (text: string) => text.replace(REACTIONS, " ").replace(TAGS, " ").replace(STRESS, "$1").replace(/\s+/g, " ").trim();

/** Null when fine. Same rule as every other line (no digit, number word or squad name outside a slot), plus only the approved tags, reactions and stress marks. */
export function checkShowTemplate(lines: ScriptLine[], slots: string[] = SHOW_SLOTS): string | null {
  for (const l of lines) {
    for (const m of l.text.matchAll(SLOT)) if (!slots.includes(m[1]!)) return `unknown slot {${m[1]}}`;
    if (/[<>]/.test(l.text)) return "break marks are added by the code";
    for (const m of l.text.matchAll(REACTIONS)) if (!REACTION_WORDS.has(m[1]!)) return `reaction [[${m[1]}]] not approved`;
    const noReactions = l.text.replace(REACTIONS, " ");
    for (const m of noReactions.matchAll(TAGS)) if (!EMOTIONS.has(m[1]!)) return `tag [${m[1]}] not approved`;
    if (/[[\]]/.test(noReactions.replace(TAGS, " "))) return "stray bracket";
    if (!/^\[\w+\]/.test(l.text)) return "every line starts with an emotion tag";
    if ((l.text.match(/\*\*/g) ?? []).length % 2) return "unpaired stress mark";
    if (/\b(too|won|ate)\b/i.test(spokenOf(l.text))) return "sounds like a number or a different word to the listening check";
    const bad = forbiddenIn(spokenOf(l.text.replace(SLOT, " ")), squad);
    if (bad) return bad;
  }
  return null;
}

const hash = (text: string) => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 11);
const wordCount = (lines: ScriptLine[]) => spokenOf(lines.map((l) => l.text).join(" ")).split(/\s+/).filter(Boolean).length;

function slotValues(f: ShowFacts): Record<string, string> {
  const [b1, b2] = f.top;
  return {
    team: f.team, other: f.other, score: spokenScore(f.runs, f.wickets), overs: spokenOversWithUnit(f.legalBalls),
    b1: b1 ? surname(b1.name) : "", b1runs: b1 ? spokenRuns(b1.runs) : "", b1balls: b1 ? `${words(b1.balls)} ${b1.balls === 1 ? "ball" : "balls"}` : "",
    b2: b2 ? surname(b2.name) : "", b2runs: b2 ? spokenRuns(b2.runs) : "", b2balls: b2 ? `${words(b2.balls)} ${b2.balls === 1 ? "ball" : "balls"}` : "",
    bowler: surname(f.bowler.name), bwk: spokenWickets(f.bowler.wickets), bruns: spokenRuns(f.bowler.runs), bov: spokenOversWithUnit(f.bowler.legalBalls),
    pp: spokenScore(f.powerplay.runs, f.powerplay.wickets), dd: f.death ? spokenScore(f.death.runs, f.death.wickets) : "",
    fours: `${words(f.fours)} ${f.fours === 1 ? "four" : "fours"}`, sixes: `${words(f.sixes)} ${f.sixes === 1 ? "six" : "sixes"}`, fow: f.firstWicketRuns === null ? "" : spokenRuns(f.firstWicketRuns),
    need: spokenRuns(f.ending.kind === "target" ? f.ending.need : 0), winner: f.ending.kind === "won" ? f.ending.winner : "", margin: f.ending.kind === "won" ? f.ending.margin : "",
  };
}

const capitalise = (t: string) => t.replace(/(^|[.!?]\s+|\]\s+)([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());
const fillLines = (lines: ScriptLine[], values: Record<string, string>): ScriptLine[] =>
  lines.map((l) => ({ speaker: l.speaker, text: capitalise(l.text.replace(SLOT, (_, k: string) => values[k] ?? "")) }));

/**
 * The innings show: a lively intro, the batting, the bowling, the three highlights, then the ending. Powerplay, boundaries,
 * first wicket and closing overs are switched on and off while the search looks for a script in the word window, which is
 * about 75 seconds at the voices' pace. Attempt 3 starts the search from a different place.
 */
export function showScript(f: ShowFacts, highlights: Highlight[], seed: string, attempt: number): Script | null {
  const values = slotValues(f);
  const ending = f.ending.kind === "target" ? ENDING_TARGET : f.ending.kind === "won" ? ENDING_WON : ENDING_LEVEL;
  const required = [INTRO, f.top.length >= 2 ? BATTING_TWO : BATTING_ONE, f.bowler.wickets > 0 ? BOWLING_WICKETS : BOWLING_NONE];
  const optional = [POWERPLAY, BOUNDARIES, ...(f.firstWicketRuns === null ? [] : [FIRST_WICKET]), ...(f.death ? [DEATH] : [])];
  const start = hash(seed) + (attempt >= 3 ? 17 : 0);
  for (let step = 0; step < SEARCH_LIMIT; step++) {
    const pick = <T,>(variants: T[], salt: number) => variants[(start + step * (salt + 3) + salt * 5) % variants.length]!;
    const lines: ScriptLine[] = [];
    required.forEach((s, i) => lines.push(...fillLines(pick(s, i), values)));
    optional.forEach((s, i) => { if (((step + hash(seed)) >> i) & 1) lines.push(...fillLines(pick(s, 10 + i), values)); });
    highlights.forEach((h, i) => lines.push(...fillLines(pick(HIGHLIGHTS[h.kind], 20 + i), slotsFor(h, "surname", words))));
    lines.push(...fillLines(pick(ending, 9), values));
    const n = wordCount(lines);
    if (n >= SHOW_MIN_WORDS && n <= SHOW_MAX_WORDS) {
      return { template: `show:${step}`, lines, spoken: spokenOf(lines.map((l) => l.text).join(" ")) };
    }
  }
  return null;
}

/** Everything needed to make or check an innings' show from its balls. */
export function showFor(inningsBalls: ReadonlyArray<EngineBall>, matchId: string, runId: number, attempt: number): Script | null {
  const f = showFacts(inningsBalls);
  return showScript(f, pickHighlights(inningsBalls), `${matchId}:${runId}:${f.innings}`, attempt);
}

