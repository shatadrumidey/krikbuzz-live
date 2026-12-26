import { useEffect, useRef, useState } from "react";
import type { Ball } from "@krikbuzz/shared";
import { chaseText, outcomeOf, oversOf, rateOf } from "../lib/view.js";
import { Icon } from "./Icon.js";
import { MatchStage, landing } from "./MatchStage.js";

/* Digits that change roll over once the ball has landed */
function Score({ value, cue, wait, reduce }: { value: string; cue: number; wait: number; reduce: boolean }) {
  const [shown, setShown] = useState({ now: value, was: value, turn: 0 });
  const latest = useRef(value);
  useEffect(() => {
    if (latest.current === value) return;
    latest.current = value;
    const roll = cue > 0 && !reduce;
    const timer = setTimeout(() => setShown((old) => ({ now: value, was: roll ? old.now : value, turn: old.turn + 1 })), roll ? wait : 0);
    return () => clearTimeout(timer);
  }, [value, cue, wait, reduce]);
  const was = shown.was.padStart(shown.now.length);
  return <span aria-hidden="true" className="flex">{[...shown.now].map((digit, i) => {
    const moved = was.length === shown.now.length && was[i] !== digit;
    return <span key={`${shown.now.length - i}-${moved ? shown.turn : ""}`} className="relative inline-block [clip-path:inset(-.02em_0)]">
      {moved && <span className="absolute top-0 left-0 motion-safe:animate-[digit-out_.32s_cubic-bezier(.4,0,.2,1)_both] motion-reduce:hidden">{was[i]}</span>}
      <span className={`inline-block ${moved ? "motion-safe:animate-[digit-in_.32s_cubic-bezier(.2,.7,.2,1)_both]" : ""}`}>{digit}</span>
    </span>;
  })}</span>;
}

export function Board({ ball, shown, teams, cue, reduce, radio, toggleRadio, caption }: {
  /** The newest ball on screen. `shown` is the ball being animated, which differs during a replay. */
  ball: Ball; shown: Ball; teams: readonly [string, string]; cue: number; reduce: boolean; radio: boolean; toggleRadio: () => void; caption: string;
}) {
  const result = outcomeOf(shown);
  const second = ball.innings === 2;
  const chase = chaseText(ball, teams);
  const score = `${ball.score.runs}/${ball.score.wickets}`;
  const stats = [[oversOf(ball.score.legalBalls), "overs"], [rateOf(ball), "run rate"]] as const;
  return <section aria-label="Match score" className="flex min-w-0 flex-col">
    <h1 className="k-headline px-1 lg:text-[56px]">{teams[second ? 1 : 0]}</h1>
    <p className="mt-1.5 px-1"><span className="text-red">vs {teams[second ? 0 : 1]}</span>, {second ? "2nd" : "1st"} innings</p>
    <div className="k-card k-hero relative mt-5 grid flex-1 gap-2 lg:min-h-[340px] lg:grid-cols-[auto_minmax(0,1fr)] lg:items-center lg:gap-8 lg:p-8">
      <div className="min-w-0 lg:self-start">
        <div className="flex items-center justify-between gap-3">
          <p aria-label={`Score ${score}`} className="k-num flex -mt-[.06em] -mb-[.14em] text-[84px] leading-[1.32] text-ivory max-[365px]:text-[70px] lg:text-[112px]">
            <Score value={score} cue={cue} wait={landing(result)} reduce={reduce} />
          </p>
          <button type="button" onClick={toggleRadio} aria-pressed={radio} aria-label="Radio" title="Radio" className={`k-btn k-icon rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ivory lg:absolute lg:bottom-8 lg:left-8 ${radio ? "bg-ivory text-moss" : "bg-ivory/14 text-ivory hover:bg-ivory/22"}`}><Icon name="radio" size={22} /></button>
        </div>
        <dl className="mt-4 flex flex-wrap gap-x-5 gap-y-1">
          {stats.map(([value, label]) => <div key={label} className="flex flex-row-reverse items-baseline gap-1.5"><dt className="text-[15px]">{label}</dt><dd className="k-num text-[20px]">{value}</dd></div>)}
        </dl>
        {chase && <p className="mt-2 font-bold">{chase}</p>}
        {radio && <p role="status" className="mt-4 rounded-[18px] bg-black/25 px-4 py-3.5 leading-snug text-ivory lg:absolute lg:bottom-8 lg:left-[96px] lg:mt-0 lg:max-w-[300px]">{caption || "On air"}</p>}
      </div>
      <MatchStage result={result} zone={shown.zone} cue={cue} reduce={reduce} redBall />
    </div>
  </section>;
}
