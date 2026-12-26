import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { scorecard } from "@krikbuzz/engine";
import type { Ball } from "@krikbuzz/shared";
import { describeBall, labelOf, markOf, outcomeOf, overBalls, tally } from "../lib/view.js";
import { BallMark, Icon } from "./Icon.js";
import { landing } from "./MatchStage.js";

export function BallTrack({ balls, cue }: { balls: Ball[]; cue: number }) {
  const last = balls[balls.length - 1]!;
  const current = overBalls(balls, last.innings, last.over);
  const [chosen, setChosen] = useState<number | null>(null);
  const active = current.find((b) => b.seq === chosen) ?? null;
  return <section aria-label="This over" className="k-card">
    <div className="flex items-baseline justify-between gap-3"><h2 className="k-heading">This over</h2><p aria-live="polite">{active ? labelOf(active) : tally(current)}</p></div>
    <ol className="mt-4 grid grid-cols-6 gap-2">
      {Array.from({ length: Math.max(6, current.length) }, (_, i) => {
        const ball = current[i];
        const fresh = !!ball && cue > 0 && ball.seq === last.seq;
        return <li key={i} className="mx-auto aspect-square w-full max-w-12 rounded-full bg-[#939c78]/10"><button type="button" key={fresh ? cue : "set"} aria-pressed={!!ball && active?.seq === ball.seq} disabled={!ball} aria-label={`Ball ${i + 1}: ${ball ? labelOf(ball) : "yet to bowl"}`} onClick={() => ball && setChosen(active?.seq === ball.seq ? null : ball.seq)}
          style={fresh ? { animationDelay: `${landing(outcomeOf(ball))}ms`, "--roll": `${Math.max(0, 5 - i) * 112 + 45}%` } as CSSProperties : undefined}
          className={`block size-full rounded-full text-[17px] transition-opacity enabled:cursor-pointer focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red ${active && active.seq !== ball?.seq ? "opacity-40" : ""} ${fresh ? "k-roll-in" : ""}`}>{ball && <BallMark result={outcomeOf(ball)} label={markOf(ball)} redBoundaries className={`size-full ${active?.seq === ball.seq ? "k-spin" : ""}`} />}</button></li>;
      })}
    </ol>
  </section>;
}

export type Highlights = { innings: number; highlights: string[] };

export function Feed({ balls, commentary, summaries, cue, jump, onJump, catchUp }: {
  balls: Ball[]; commentary: Record<number, string>; summaries: Highlights[]; cue: number;
  jump: number | null; onJump: () => void; catchUp?: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [hold, setHold] = useState<number | null>(null);
  const newest = balls[balls.length - 1]?.seq ?? 0;
  const visible = hold !== null ? balls.filter((b) => b.seq <= hold) : balls;
  const pending = hold === null ? 0 : balls.filter((b) => b.seq > hold).length;

  useEffect(() => {
    if (jump === null) return;
    setHold(null);
    const timer = window.setTimeout(() => {
      const row = document.getElementById(`ball-${jump}`);
      if (row && scroller.current) { scroller.current.scrollTop = row.offsetTop; row.focus({ preventScroll: true }); }
      onJump();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [jump, onJump]);

  const overs = useMemo(() => {
    const groups: { innings: 1 | 2; over: number; balls: Ball[] }[] = [];
    for (const b of visible) {
      const last = groups[groups.length - 1];
      if (last && last.innings === b.innings && last.over === b.over) last.balls.push(b);
      else groups.push({ innings: b.innings, over: b.over, balls: [b] });
    }
    return groups.reverse();
  }, [visible]);

  return <section className="relative flex min-w-0 flex-col">
    <h2 className="sr-only">Feed</h2>
    {catchUp && <button type="button" onClick={catchUp} className="k-btn k-soft k-small mb-4 self-start"><Icon name="radio" size={17} /> Listen to what you missed</button>}
    {pending > 0 && <button type="button" className="k-btn k-small k-primary absolute top-0 left-1/2 z-10 -translate-x-1/2 rounded-full whitespace-nowrap" onClick={() => { setHold(null); if (scroller.current) scroller.current.scrollTop = 0; }}>{pending} new {pending === 1 ? "ball" : "balls"}</button>}
    <div ref={scroller} tabIndex={0} aria-label="Ball-by-ball feed" onScroll={(e) => { const away = e.currentTarget.scrollTop > 42; setHold((old) => (away ? old ?? newest : null)); }} className="k-scroll relative -mx-2 max-h-[max(440px,calc(100dvh-190px))] overflow-y-auto px-2 pb-6 [mask-image:linear-gradient(#000_calc(100%_-_36px),transparent)] md:max-h-[560px]">
      {summaries.map((s) => <section key={s.innings} aria-label={`Innings ${s.innings} highlights`} className="k-note mb-5">
        <h3 className="k-tag">Innings {s.innings} highlights</h3>
        <ul className="mt-2 grid gap-1.5">{s.highlights.map((line) => <li key={line}>{line}</li>)}</ul>
      </section>)}
      {overs.map((group) => <section key={`${group.innings}-${group.over}`} aria-label={`Over ${group.over}`} className="mt-9 first:mt-0">
        <div className="mb-3 flex items-baseline justify-between gap-3"><h3 className="k-heading">Over {group.over}</h3><span>{tally(group.balls)}</span></div>
        <ol>
          {[...group.balls].reverse().map((ball) => {
            const fresh = cue > 0 && ball.seq === newest;
            return <li id={`ball-${ball.seq}`} tabIndex={-1} key={ball.seq} style={fresh ? { animationDelay: `${landing(outcomeOf(ball))}ms` } : undefined} className={`grid rounded-[14px] focus:bg-[#455447]/10 ${fresh ? "motion-safe:animate-[row-open_.3s_ease-out_both]" : ""}`}>
              <div className="grid min-h-0 grid-cols-[36px_1fr_auto] items-center gap-x-4 overflow-hidden">
                <BallMark result={outcomeOf(ball)} label={markOf(ball)} className="my-1.5 size-9" />
                <span className={`py-1.5 leading-snug ${ball.wicket ? "font-bold text-red" : ""}`}>{commentary[ball.seq] ?? describeBall(ball)}</span>
                <span className="text-[14px] tabular-nums">{ball.overLabel}</span>
              </div>
            </li>;
          })}
        </ol>
      </section>)}
    </div>
  </section>;
}

export function Scorecard({ balls, innings, onSwitch }: { balls: Ball[]; innings: 1 | 2; onSwitch: (() => void) | null }) {
  const card = useMemo(() => scorecard(balls).innings.find((c) => c.innings === innings), [balls, innings]);
  const batters = [...(card?.batters ?? [])].sort((a, b) => b.runs - a.runs);
  const bowlers = [...(card?.bowlers ?? [])].sort((a, b) => b.wickets - a.wickets || a.economy - b.economy);
  return <section>
    <h2 className="sr-only">Scorecard</h2>
    {onSwitch && <button type="button" className="k-btn k-soft k-small mb-4" onClick={onSwitch}>{innings === 2 ? "Show first innings" : "Show the chase"}</button>}
    <table className="w-full table-fixed">
      <thead><tr className="k-tag text-left"><th className="pb-2 font-normal"><span className="flex items-center gap-2 text-moss"><Icon name="Score" size={18} />Batting</span></th><th className="w-[66px] pb-2 text-right font-normal">Runs</th><th className="w-[88px] pb-2 text-right font-normal">Balls</th></tr></thead>
      <tbody>{batters.map((b) => <tr key={b.name}><th scope="row" className="py-2.5 text-left font-normal">{b.name}{!b.out && <span aria-label="not out"> *</span>}</th><td className="text-right font-bold tabular-nums"><span className="inline-flex items-center gap-1.5">{b.out && !b.runs && <span role="img" aria-label="out for a duck" title="Duck" className="text-[#939c78]"><Icon name="duck" size={18} /></span>}{b.runs}</span></td><td className="text-right tabular-nums">{b.balls}</td></tr>)}</tbody>
    </table>
    <table className="mt-9 w-full table-fixed">
      <thead><tr className="k-tag text-left"><th className="pb-2 font-normal"><span className="flex items-center gap-2 text-red"><Icon name="ball" size={17} />Bowling</span></th><th className="w-[66px] pb-2 text-right font-normal">Overs</th><th className="w-[88px] pb-2 text-right font-normal">Wickets</th></tr></thead>
      <tbody>{bowlers.map((b) => <tr key={b.name}><th scope="row" className="py-2.5 text-left font-normal">{b.name}</th><td className="text-right tabular-nums">{b.overs}</td><td className="text-right font-bold tabular-nums">{b.wickets}</td></tr>)}</tbody>
    </table>
  </section>;
}
