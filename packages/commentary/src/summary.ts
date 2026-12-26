import { DEFAULT_TEAMS, type EngineBall, scorecard } from "@krikbuzz/engine";
import aiSummaries from "./ai-summaries.json" with { type: "json" };
import { forbiddenIn, squadWords } from "./words.js";

export type Highlight =
  | { kind: "over"; over: number; runs: number; bowler: string }
  | { kind: "partnership"; batter1: string; batter2: string; runs: number; balls: number }
  | { kind: "wicket"; batter: string; runs: number; balls: number; out: string; bowler: string | null };

export type Say = (n: number) => string;
const plural = (n: number, one: string, say: Say) => `${say(n)} ${one}${n === 1 ? "" : "s"}`;

/**
 * Plain rules, no AI: the over with the most runs, the partnership with the most runs, and the wicket that was the
 * dismissal of the highest scorer. Ties go to the earlier one. Missing pieces (no wicket yet) are left out.
 */
export function pickHighlights(innings: ReadonlyArray<EngineBall>): Highlight[] {
  if (!innings.length) return [];
  const card = scorecard(innings).innings[0]!;
  const out: Highlight[] = [];

  const over = [...card.overRuns].sort((a, b) => b.runs - a.runs || a.over - b.over)[0];
  if (over) {
    const bowler = [...innings].reverse().find((b) => b.over === over.over)?.bowler;
    if (bowler) out.push({ kind: "over", over: over.over, runs: over.runs, bowler });
  }

  const stand = [...card.partnerships].sort((a, b) => b.runs - a.runs || a.wicket - b.wicket)[0];
  if (stand) out.push({ kind: "partnership", batter1: stand.batters[0], batter2: stand.batters[1], runs: stand.runs, balls: stand.balls });

  const gone = card.batters.filter((b) => b.out !== null).sort((a, b) => b.runs - a.runs)[0];
  if (gone) {
    const ball = innings.find((b) => b.wicket?.out === gone.name);
    out.push({ kind: "wicket", batter: gone.name, runs: gone.runs, balls: gone.balls, out: ball?.wicket?.kind ?? "bowled", bowler: ball && ball.wicket!.kind !== "runout" ? ball.bowler : null });
  }
  return out;
}

const HOW: Record<string, (bowler: string | null) => string> = {
  bowled: (b) => `being bowled by ${b}`,
  caught: (b) => `being caught off ${b}`,
  lbw: (b) => `falling lbw to ${b}`,
  stumped: (b) => `being stumped off ${b}`,
  runout: () => "being run out",
};

/** Hand-written sentences. Every number and name comes in through a slot; the checker below enforces it. */
export const SUMMARY_SENTENCES: Record<Highlight["kind"], string[]> = {
  over: [
    "The biggest over was over {over}, when {bowler} went for {runs}.",
    "{bowler} had a tough time in over {over}, which cost {runs}.",
    "Over {over} was the big over, with {runs} taken off {bowler}.",
    "The innings turned in over {over}, with {runs} taken off {bowler}.",
    "Nothing hurt more than over {over}, when {runs} came off {bowler}.",
    "Over {over} went for {runs} off {bowler}, the biggest of the innings.",
  ],
  partnership: [
    "The best stand was between {batter1} and {batter2}, who added {runs} in {balls}.",
    "{batter1} and {batter2} put on {runs} together, the biggest partnership, from {balls}.",
    "The partnership that mattered: {runs} from {balls} by {batter1} and {batter2}.",
    "{batter1} and {batter2} batted together for {balls} and added {runs}.",
    "{batter1} and {batter2} built the best stand, {runs} from {balls}.",
    "It was {batter1} and {batter2} who held the innings together, with {runs} in {balls}.",
  ],
  wicket: [
    "The costliest wicket was {batter}, out for {runs} after {balls}, {how}.",
    "Losing {batter} hurt most: {runs} from {balls} before {how}.",
    "{batter} was the big wicket, making {runs} from {balls} before {how}.",
    "The wicket that stung was {batter}, gone for {runs} off {balls}, {how}.",
    "{batter} had made {runs} off {balls} when the end came, {how}.",
    "The biggest breakthrough came with {batter}, who made {runs} from {balls} before {how}.",
  ],
};

/** Written ahead by a model, read through, and held to the same checker. Used before the hand-written ones. */
export const AI_SUMMARY_SENTENCES: Record<Highlight["kind"], string[]> = aiSummaries;

const ALLOWED: Record<Highlight["kind"], string[]> = {
  over: ["over", "runs", "bowler"],
  partnership: ["batter1", "batter2", "runs", "balls"],
  wicket: ["batter", "runs", "balls", "how"],
};
const SLOT = /\{(\w+)\}/g;
const squad = squadWords(DEFAULT_TEAMS);

/** Null when fine. A sentence may not hold a digit, a number word, a squad name or a slot of the wrong kind. */
export function checkSummarySentence(kind: Highlight["kind"], template: string): string | null {
  const found = [...template.matchAll(SLOT)].map((m) => m[1]!);
  for (const s of found) if (!ALLOWED[kind].includes(s)) return `unknown slot {${s}}`;
  for (const s of ALLOWED[kind]) if (s !== "how" && !found.includes(s)) return `missing slot {${s}}`;
  return forbiddenIn(template.replace(SLOT, " "), squad);
}

/** Worker and server build the same summary from the same balls and this seed, so a late fan reads the same words. */
export const summarySeed = (matchId: string, runId: number, innings: number) => `${matchId}:${runId}:${innings}`;

const surname = (full: string) => full.split(/[\s.]+/).filter(Boolean).pop()!;
const hash = (text: string) => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

export type NameStyle = "full" | "surname";

export function slotsFor(h: Highlight, style: NameStyle, say: Say = String): Record<string, string> {
  const nm = style === "full" ? (n: string) => n : surname;
  switch (h.kind) {
    case "over": return { over: say(h.over), runs: plural(h.runs, "run", say), bowler: nm(h.bowler) };
    case "partnership": return { batter1: nm(h.batter1), batter2: nm(h.batter2), runs: plural(h.runs, "run", say), balls: plural(h.balls, "ball", say) };
    case "wicket": return {
      batter: nm(h.batter), runs: plural(h.runs, "run", say), balls: plural(h.balls, "ball", say),
      how: (HOW[h.out] ?? HOW.bowled!)(h.bowler ? nm(h.bowler) : null),
    };
  }
}

/** The card text for an innings: one sentence per highlight. `seed` only picks between equally good sentences. */
export function describeHighlights(highlights: Highlight[], seed: string, style: NameStyle = "full", say: Say = String): string[] {
  return highlights.map((h) => {
    const list = AI_SUMMARY_SENTENCES[h.kind].length ? AI_SUMMARY_SENTENCES[h.kind] : SUMMARY_SENTENCES[h.kind];
    const slots = slotsFor(h, style, say);
    return list[hash(`${seed}:${h.kind}`) % list.length]!.replace(SLOT, (_, k: string) => slots[k]!);
  });
}
