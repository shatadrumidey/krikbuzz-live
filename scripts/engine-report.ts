import { DEFAULT_TEAMS, playMatch, scorecard } from "../packages/engine/src/index.ts";
let t1 = 0, w1 = 0, f = 0, s6 = 0, ch = 0, wd = 0, n = 500, balls1 = 0, chaseWins = 0;
for (let seed = 1; seed <= n; seed++) {
  const b = playMatch(DEFAULT_TEAMS, seed);
  const c = scorecard(b);
  t1 += c.innings[0]!.total; w1 += c.innings[0]!.wickets; balls1 += c.innings[0]!.legalBalls;
  for (const x of b.filter(x => x.innings === 1)) { if (x.runsBat === 4) f++; if (x.runsBat === 6) s6++; if (x.extraType==='wide') wd++; }
  const last = b[b.length-1]!; if (last.score.runs >= last.score.target!) chaseWins++;
}
console.log({ avgFirstInnings: (t1/n).toFixed(1), avgWickets: (w1/n).toFixed(2), foursPerInn: (f/n).toFixed(1), sixesPerInn: (s6/n).toFixed(1), widesPerInn:(wd/n).toFixed(1), avgBallsInn1:(balls1/n).toFixed(0), chaseWinPct: (100*chaseWins/n).toFixed(0) });
const card = scorecard(playMatch(DEFAULT_TEAMS, 7)).innings[0]!;
console.log(`\nInnings 1: ${card.total}/${card.wickets} (${card.overs} ov) RR ${card.runRate}`);
for (const b of card.batters) console.log(b.name.padEnd(12), String(b.runs).padStart(3), `(${b.balls})`.padStart(6), `4x${b.fours} 6x${b.sixes}`.padEnd(10), b.out ?? "not out");
console.log("Extras", JSON.stringify(card.extras));
for (const b of card.bowlers) console.log(b.name.padEnd(12), b.overs.padStart(4), `m${b.maidens}`, `${b.runs}-${b.wickets}`, `econ ${b.economy}`);
console.log("FoW", card.fallOfWickets.map(f => `${f.wicket}-${f.runs} (${f.batter}, ${f.overs})`).join(", "));
