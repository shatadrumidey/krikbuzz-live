import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { DEFAULT_TEAMS } from "@krikbuzz/engine";
import { writeTvDelayMs } from "../lib/storage.js";
import { useLive } from "../lib/useLive.js";
import { markOf, outcomeOf, oversOf, describeBall } from "../lib/view.js";
import { BallLoader, BallMark, Icon } from "../ui/Icon.js";

const DEFAULT_DELAY_S = 28;
const MAX_DELAY_S = 90;

/** A stand-in for a television broadcast: the same live match, shown a chosen number of seconds late. */
export default function PretendTv() {
  const [delay, setDelay] = useState(DEFAULT_DELAY_S);
  const [saved, setSaved] = useState(false);
  const { state, store } = useLive("demo", DEFAULT_DELAY_S * 1000);
  useEffect(() => { store?.setDelay(delay * 1000); }, [store, delay]);
  useEffect(() => { document.title = "Pretend TV · Krikbuzz"; }, []);

  const ball = state.balls[state.balls.length - 1];
  const step = (d: number) => { setDelay((n) => Math.min(MAX_DELAY_S, Math.max(0, n + d))); setSaved(false); };
  const dot = ball && markOf(ball) === "0";

  return <main className="mx-auto max-w-[760px] px-5 pt-4 pb-14 md:py-12">
    <Link to="/" className="inline-flex min-h-11 items-center gap-2 font-bold text-accent"><span className="rotate-180"><Icon name="arrow" size={18} /></span>Back to match</Link>
    <h1 className="k-headline mt-5">Pretend TV</h1>
    <section className="k-hero mt-7 overflow-hidden rounded-[30px] p-6 shadow-[0_14px_34px_-20px_rgb(44_58_46/.5)] md:p-9">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="k-heading">{DEFAULT_TEAMS[0].name} vs {DEFAULT_TEAMS[1].name}</h2><span className="k-tag rounded-full bg-ondark/12 px-4 py-2">{delay} s behind</span></div>
      {ball ? <>
        <p className="k-num mt-10 text-[84px] leading-[.9] md:text-[112px]">{ball.score.runs}/{ball.score.wickets}</p>
        <p className="mt-4 text-[18px] tabular-nums">{oversOf(ball.score.legalBalls)} overs, {DEFAULT_TEAMS[ball.innings - 1]!.name} batting</p>
        <p className="mt-6 flex items-center gap-3"><BallMark result={outcomeOf(ball)} label={markOf(ball)} className={`size-9 shrink-0 ${dot ? "bg-ondark/12! text-ondark!" : ball.wicket ? "" : "bg-ivory! text-moss!"}`} />{state.commentary[ball.seq] ?? describeBall(ball)}</p>
      </> : <BallLoader label="Tuning in" />}
    </section>
    <section className="k-card mt-5 grid gap-5">
      <div className="flex items-center justify-between gap-2"><button type="button" onClick={() => step(-1)} className="k-btn k-soft">-1 s</button><span className="k-num min-w-12 text-center text-[30px]" aria-label={`${delay} seconds`}>{delay} s</span><button type="button" onClick={() => step(1)} className="k-btn k-soft">+1 s</button></div>
      <button type="button" className="k-btn k-primary" onClick={() => { writeTvDelayMs(delay * 1000); setSaved(true); }}>Use this delay</button>
      {saved && <p role="status">Delay saved. <Link to="/" className="font-bold text-accent">Return to the match.</Link></p>}
    </section>
  </main>;
}
