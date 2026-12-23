import { forbiddenIn, squadWords } from "@krikbuzz/commentary";
import { DEFAULT_TEAMS, type EngineBall } from "@krikbuzz/engine";
import { spokenOversWithUnit, spokenRuns, spokenScore, spokenWickets } from "./spoken.js";

export const MIN_WORDS = 20;
export const MAX_WORDS = 28;
const BIG_OVER_RUNS = 13;
const QUIET_OVER_RUNS = 4;
const EXCITED_KINDS = new Set<OverKind>(["wicket", "big"]);

export type OverKind = "wicket" | "big" | "quiet" | "normal";
export type OverFacts = {
  innings: number; over: number; kind: OverKind; bowler: string; striker: string; hitter: string; out: string | null;
  overRuns: number; overWickets: number; runs: number; wickets: number; legalBalls: number;
};
export type ScriptLine = { speaker: 0 | 1; text: string };
export type Script = { template: string; lines: ScriptLine[]; spoken: string };

const surname = (full: string) => full.split(/[\s.]+/).filter(Boolean).pop()!;

/** One entry per finished over of a planned match, worked out only from its balls. */
export function overFacts(balls: ReadonlyArray<EngineBall>): OverFacts[] {
  const out: OverFacts[] = [];
  let group: EngineBall[] = [];
  const flush = () => {
    const last = group[group.length - 1];
    if (!last || !(last.overEnd || last.inningsEnd)) { group = []; return; }
    const overRuns = group.reduce((n, b) => n + b.runsBat + b.extras, 0);
    const wicketBalls = group.filter((b) => b.wicket);
    const bigHits = group.filter((b) => b.runsBat >= 4).length;
    const kind: OverKind = wicketBalls.length ? "wicket" : overRuns >= BIG_OVER_RUNS || bigHits >= 3 ? "big" : overRuns <= QUIET_OVER_RUNS ? "quiet" : "normal";
    const perBatter = new Map<string, number>();
    for (const b of group) perBatter.set(b.striker, (perBatter.get(b.striker) ?? 0) + b.runsBat);
    const hitter = [...perBatter.entries()].sort((a, b) => b[1] - a[1])[0]![0];
    out.push({
      innings: last.innings, over: last.over, kind, bowler: last.bowler, striker: last.striker, hitter,
      out: wicketBalls.length ? (wicketBalls[0]!.wicket!.out) : null,
      overRuns, overWickets: wicketBalls.length, runs: last.score.runs, wickets: last.score.wickets, legalBalls: last.score.legalBalls,
    });
    group = [];
  };
  for (const b of balls) {
    if (group.length && (group[0]!.innings !== b.innings || group[0]!.over !== b.over)) flush();
    group.push(b);
  }
  flush();
  return out;
}

const T = (a: string, b: string, c?: string): ScriptLine[] => [{ speaker: 0, text: a }, { speaker: 1, text: b }, ...(c ? [{ speaker: 0 as const, text: c }] : [])];

/** Hand-written exchanges. Slots only: no digit, number word or squad name may appear outside a slot. */
export const TEMPLATES: Record<OverKind, ScriptLine[][]> = {
  wicket: [
    T("[excited] Wicket! {bowler} strikes, and {out} is on the way back to the pavilion.", "That was loose from {out}. {bowler} will happily take it.", "It is {score} after {overs}."),
    T("[excited] Gone! {bowler} has {out}, and the fielders are all celebrating.", "Poor shot, really. Now {score} after {overs}."),
    T("[excited] {out} has to go, and {bowler} gets the breakthrough!", "The pressure told. The side are {score} after {overs}, and that hurts.", "Big moment in this innings."),
    T("[excited] Out! {bowler} gets {out} and the crowd is on its feet.", "That is what tight lines do to you. {score} now.", "Only {runs} came from the over."),
    T("[excited] {bowler} breaks through, {out} departs!", "Nobody forced that. It is {score} after {overs}, and a new batter walks in."),
    T("[excited] Wicket falls! {out} goes, {bowler} the bowler.", "He had no answer to that. The score reads {score} after {overs}.", "{wickets} in the over, remember."),
  ],
  big: [
    T("[excited] What an over! {runs} came off it, and {bowler} will want that back.", "Nowhere to hide there. {score} after {overs}."),
    T("[excited] {bowler} is being hit all around the ground, {runs} from that over!", "Bad lengths get punished, simple as that. It is {score} now."),
    T("[excited] {hitter} is on fire, and {runs} came from the over!", "That is how you take the game away. {score} after {overs}.", "Brilliant batting."),
    T("[excited] Boundaries everywhere, {runs} from {bowler}'s over!", "He lost his length and paid for it. It is {score} after {overs}."),
    T("[excited] Big over for the batters, {runs} taken off {bowler}!", "The bowlers need a plan now. {score} after {overs}, and the runs keep coming."),
    T("[excited] {hitter} goes after {bowler} and takes {runs}!", "Good shots, but the bowling was friendly. The side are {score} after {overs}."),
  ],
  quiet: [
    T("{bowler} keeps it tight, and the over brings {runs}.", "Good bowling, nothing to hit. {score} after {overs}."),
    T("A quiet over from {bowler}, just {runs} from the over.", "That is the way. Dot after dot builds pressure. It is {score} after {overs}."),
    T("{bowler} gives nothing away, with {runs} coming from it.", "Quiet overs like that win matches. {score} after {overs}.", "{striker} is still there."),
    T("Tight stuff from {bowler}. The over goes for {runs}.", "The batters could not find a gap. {score} after {overs}."),
    T("{striker} is kept quiet, and the over brings {runs}.", "Patient bowling from {bowler}. The side are {score} after {overs}, going nowhere fast."),
    T("An over of discipline from {bowler}, only {runs} off it.", "Credit to the bowler. It is {score} after {overs}.", "The batters will be itching to attack."),
  ],
  normal: [
    T("That is the end of the over, {runs} from it, and {striker} is still there.", "Sensible cricket. {score} after {overs}."),
    T("{bowler} finishes, and the over goes for {runs}.", "Nothing wild in it. It is {score} after {overs}.", "{striker} is settling in."),
    T("A steady over from {bowler}, with {runs} taken.", "Just ticking along. {score} after {overs}, and nobody is panicking."),
    T("{runs} from the over, and {striker} keeps the score moving.", "That is the kind of over you forget. The side are {score} after {overs}."),
    T("{bowler} wraps up the over, {runs} off it.", "Fair enough. Neither side won that over. It is {score} after {overs}.", "On we go."),
    T("The over ends with {runs} on the board, and {striker} on strike.", "Smart cricket. It is {score} after {overs}, and the innings is ticking along."),
  ],
};

const SLOT = /\{(\w+)\}/g;
const TAG = /\[[a-z_]+(:[\d.]+)?\]/g;
const ALLOWED_SLOTS = new Set(["bowler", "striker", "hitter", "out", "runs", "score", "overs", "wickets"]);
const squad = squadWords(DEFAULT_TEAMS);

/** A template may not hold a digit, number word, squad name or unknown slot, and only wicket/big lines may carry [excited]. */
export function checkTemplate(kind: OverKind, lines: ScriptLine[]): string | null {
  for (const l of lines) {
    for (const m of l.text.matchAll(SLOT)) if (!ALLOWED_SLOTS.has(m[1]!)) return `unknown slot {${m[1]}}`;
    if (/\[\[/.test(l.text)) return "listener reaction tags are not used";
    const tags = l.text.match(TAG) ?? [];
    for (const t of tags) if (t !== "[excited]" || !EXCITED_KINDS.has(kind)) return `tag ${t} not allowed for ${kind}`;
    const bare = l.text.replace(SLOT, " ").replace(TAG, " ");
    const bad = forbiddenIn(bare, squad);
    if (bad) return bad;
  }
  return null;
}

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;
export const spokenText = (lines: ScriptLine[]) => lines.map((l) => l.text.replace(TAG, " ")).join(" ").replace(/\s+/g, " ").trim();

const capitalise = (t: string) => t.replace(/(^|[.!?]\s+|\]\s*)([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());

export function fillTemplate(lines: ScriptLine[], f: OverFacts): ScriptLine[] {
  const values: Record<string, string> = {
    bowler: surname(f.bowler), striker: surname(f.striker), hitter: surname(f.hitter), out: f.out ? surname(f.out) : surname(f.striker),
    runs: spokenRuns(f.overRuns), score: spokenScore(f.runs, f.wickets), overs: spokenOversWithUnit(f.legalBalls), wickets: spokenWickets(f.overWickets),
  };
  return lines.map((l) => ({ speaker: l.speaker, text: capitalise(l.text.replace(SLOT, (_, k: string) => values[k]!)) }));
}

/** Templates that fit 20 to 28 spoken words for this over, in a fixed order. */
export function fittingScripts(f: OverFacts): Script[] {
  const out: Script[] = [];
  TEMPLATES[f.kind].forEach((t, i) => {
    const lines = fillTemplate(t, f);
    const spoken = spokenText(lines);
    const n = wordCount(spoken);
    if (n >= MIN_WORDS && n <= MAX_WORDS) out.push({ template: `${f.kind}:${i}`, lines, spoken });
  });
  return out;
}

/** attempt 1 and 2 use the same script; attempt 3 uses the next one. Null means: no script left, so this over stays text only. */
export function scriptFor(f: OverFacts, attempt: number): Script | null {
  const fits = fittingScripts(f);
  if (!fits.length) return null;
  const start = (f.innings * 31 + f.over * 7) % fits.length;
  return fits[(start + (attempt >= 3 ? 1 : 0)) % fits.length]!;
}
