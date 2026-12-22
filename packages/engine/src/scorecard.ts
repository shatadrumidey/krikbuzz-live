import type { EngineBall } from "./types.js";

export type ScoreBall = EngineBall & { runId?: number };

export type BatterRow = {
  name: string; runs: number; balls: number; fours: number; sixes: number;
  out: string | null; strikeRate: number;
};
export type BowlerRow = {
  name: string; balls: number; overs: string; maidens: number; runs: number; wickets: number; economy: number;
};
export type InningsCard = {
  innings: 1 | 2;
  total: number; wickets: number; legalBalls: number; overs: string;
  runRate: number; requiredRate: number | null; target: number | null;
  extras: { wides: number; noballs: number; byes: number; legbyes: number; total: number };
  batters: BatterRow[]; bowlers: BowlerRow[];
  fallOfWickets: { wicket: number; runs: number; batter: string; overs: string }[];
  partnerships: { wicket: number; runs: number; balls: number; batters: [string, string] }[];
  overRuns: { over: number; runs: number }[];
  complete: boolean;
};
export type ScoreCard = { innings: InningsCard[] };

export const formatOvers = (legalBalls: number) => `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
const rate = (runs: number, balls: number) => (balls === 0 ? 0 : (runs * 6) / balls);
const round2 = (n: number) => Math.round(n * 100) / 100;

function dismissal(b: EngineBall): string {
  const w = b.wicket!;
  switch (w.kind) {
    case "bowled": return `b ${b.bowler}`;
    case "lbw": return `lbw b ${b.bowler}`;
    case "caught": return w.fielder === b.bowler ? `c & b ${b.bowler}` : `c ${w.fielder} b ${b.bowler}`;
    case "stumped": return `st ${w.fielder} b ${b.bowler}`;
    case "runout": return `run out (${w.fielder})`;
  }
}

/** Pure function of the balls. The server and the phone both run this, so they cannot disagree. */
export function scorecard(balls: ReadonlyArray<ScoreBall>): ScoreCard {
  const cards: InningsCard[] = [];
  for (const innings of [1, 2] as const) {
    const list = balls.filter((b) => b.innings === innings);
    if (!list.length) continue;
    const last = list[list.length - 1]!;

    const batters = new Map<string, BatterRow>();
    const bowlers = new Map<string, BowlerRow>();
    const overCharge = new Map<string, number>();
    const overLegal = new Map<string, number>();
    const overRuns = new Map<number, number>();
    const extras = { wides: 0, noballs: 0, byes: 0, legbyes: 0, total: 0 };
    const fall: InningsCard["fallOfWickets"] = [];
    const partnerships: InningsCard["partnerships"] = [];
    let pRuns = 0, pBalls = 0, runs = 0, wickets = 0, legalBalls = 0;

    const row = (name: string): BatterRow => {
      let r = batters.get(name);
      if (!r) batters.set(name, (r = { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: null, strikeRate: 0 }));
      return r;
    };

    for (const b of list) {
      const striker = row(b.striker);
      row(b.nonStriker);
      const total = b.runsBat + b.extras;
      runs += total;
      pRuns += total;
      overRuns.set(b.over, (overRuns.get(b.over) ?? 0) + total);

      striker.runs += b.runsBat;
      if (b.extraType !== "wide") striker.balls += 1;
      if (b.runsBat === 4) striker.fours += 1;
      if (b.runsBat === 6) striker.sixes += 1;

      if (b.extraType === "wide") extras.wides += b.extras;
      else if (b.extraType === "noball") extras.noballs += b.extras;
      else if (b.extraType === "bye") extras.byes += b.extras;
      else if (b.extraType === "legbye") extras.legbyes += b.extras;
      extras.total += b.extras;

      let bw = bowlers.get(b.bowler);
      if (!bw) bowlers.set(b.bowler, (bw = { name: b.bowler, balls: 0, overs: "0.0", maidens: 0, runs: 0, wickets: 0, economy: 0 }));
      const charged = b.runsBat + (b.extraType === "wide" || b.extraType === "noball" ? b.extras : 0);
      bw.runs += charged;
      const ok = `${b.bowler}|${b.over}`;
      overCharge.set(ok, (overCharge.get(ok) ?? 0) + charged);
      if (b.legal) { legalBalls += 1; bw.balls += 1; pBalls += 1; overLegal.set(ok, (overLegal.get(ok) ?? 0) + 1); }

      if (b.wicket) {
        wickets += 1;
        const outRow = row(b.wicket.out);
        outRow.out = dismissal(b);
        if (b.wicket.kind !== "runout") bw.wickets += 1;
        fall.push({ wicket: wickets, runs, batter: b.wicket.out, overs: formatOvers(legalBalls) });
        partnerships.push({ wicket: wickets, runs: pRuns, balls: pBalls, batters: [b.striker, b.nonStriker] });
        pRuns = 0; pBalls = 0;
      }
    }
    if (!last.inningsEnd || last.score.wickets < 10) {
      partnerships.push({ wicket: wickets + 1, runs: pRuns, balls: pBalls, batters: [last.striker, last.nonStriker] });
    }

    for (const r of batters.values()) r.strikeRate = round2(r.balls === 0 ? 0 : (r.runs * 100) / r.balls);
    for (const r of bowlers.values()) {
      r.overs = formatOvers(r.balls);
      r.economy = round2(rate(r.runs, r.balls));
    }
    for (const [key, charged] of overCharge) {
      const name = key.split("|")[0];
      const completed = overLegal.get(key) === 6;
      if (charged === 0 && completed) bowlers.get(name!)!.maidens += 1;
    }

    const target = last.score.target;
    const left = 120 - legalBalls;
    cards.push({
      innings, total: runs, wickets, legalBalls, overs: formatOvers(legalBalls),
      runRate: round2(rate(runs, legalBalls)),
      requiredRate: target !== null && left > 0 ? round2(rate(target - runs, left)) : null,
      target, extras, batters: [...batters.values()], bowlers: [...bowlers.values()],
      fallOfWickets: fall, partnerships,
      overRuns: [...overRuns].map(([over, r]) => ({ over, runs: r })),
      complete: last.inningsEnd,
    });
  }
  return { innings: cards };
}
