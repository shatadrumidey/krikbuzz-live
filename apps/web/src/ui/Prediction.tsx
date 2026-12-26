import { useEffect, useState } from "react";
import { predictionsAllowed, NEEDS_LIVE_MESSAGE } from "@krikbuzz/client-core";
import { BUCKETS, type Ball, type Bucket } from "@krikbuzz/shared";
import { OVER_MS, lockMsLeft, openOver, pickState, type Pick } from "../lib/view.js";
import { Icon, RedBall } from "./Icon.js";

const TICK_MS = 250;

function summary(pick: Pick, balls: Ball[]): string {
  const s = pickState(pick, balls);
  const head = `Over ${pick.over}:`;
  if (s.kind === "scored") return `${head} ${s.runs} runs, +${s.points}`;
  if (s.kind === "void") return `${head} not bowled, no points`;
  return `${head} your pick ${pick.bucket}${s.kind === "locked" ? ", locked" : ""}`;
}

export function Prediction({ balls, picks, delayMs, offline, serverNow, busy, problem, reduce, onPick }: {
  balls: Ball[]; picks: Pick[]; delayMs: number; offline: boolean; serverNow: () => number;
  busy: boolean; problem: string; reduce: boolean; onPick: (over: { innings: 1 | 2; over: number }, bucket: Bucket) => void;
}) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const last = balls[balls.length - 1];
  const open = openOver(last);
  const left = open ? lockMsLeft(balls, serverNow()) : 0;
  const same = (p: Pick, o: { runId: number; innings: number; over: number }) => p.runId === o.runId && p.innings === o.innings && p.over === o.over;
  const choice = open ? picks.find((p) => same(p, open))?.bucket ?? null : null;
  const allowed = predictionsAllowed(delayMs);
  const can = !!open && left > 0 && allowed && !offline;
  // The pick for the over being bowled, or else the result of the one just finished.
  const current = last && picks.find((p) => same(p, last));
  const previous = last && !current ? picks.find((p) => p.runId === last.runId && p.innings === last.innings && p.over === last.over - 1) : undefined;
  const note = current ?? previous;
  const title = open ? `Runs in over ${open.over}?` : "Predictions";
  const status = !allowed ? NEEDS_LIVE_MESSAGE : !open ? "Next match soon" : left === 0 ? "Locked" : "";

  return <section aria-label="Prediction" className="k-card k-sage">
    <div className="flex items-baseline justify-between gap-2"><h2 className="k-heading shrink-0">{title}</h2><span role="status" className={`tabular-nums ${allowed ? "" : "text-right text-[15px] font-bold text-accent"}`}>{status || (can && !choice ? <span aria-hidden="true">{Math.ceil(left / 1000)} s</span> : "")}</span></div>
    <div className="mt-5 grid grid-cols-3 gap-2" role="group" aria-label={title}>
      {BUCKETS.map((item) => <button key={item} type="button" aria-pressed={choice === item} onClick={() => open && onPick(open, item)} disabled={!can || !!choice || busy} className={`relative h-[52px] overflow-hidden rounded-[18px] text-[17px] font-bold tabular-nums transition-colors enabled:cursor-pointer enabled:hover:bg-white ${choice === item ? "bg-red text-ivory" : can && !choice ? "bg-ivory" : "bg-ivory/60 text-ink/55"}`}>{choice === item && <svg aria-hidden="true" viewBox="0 0 24 52" fill="none" stroke="currentColor" className="k-stitch absolute inset-y-0 right-1 h-full opacity-45"><path d="M10-2c6 18 6 38 0 56" strokeWidth="1.300" /><path d="M6-2c6 18 6 38 0 56M14-2c6 18 6 38 0 56" strokeWidth="1.300" strokeDasharray="2.200 2.600" /></svg>}<span className="relative">{item}</span></button>)}
    </div>
    <div role="progressbar" aria-label="Prediction time remaining" aria-valuemin={0} aria-valuemax={OVER_MS / 1000} aria-valuenow={Math.ceil(left / 1000)} className="relative mt-5 flex h-6 items-center"><Icon name={open && left === 0 ? "bowled" : "menu"} size={20} /><div className="absolute right-0 bottom-0.5 left-7 h-0.5 rounded-full bg-moss/20" /><div className="relative ml-1 h-full flex-1"><div className={`absolute inset-y-0 left-0 min-w-4 ${reduce ? "" : "motion-safe:transition-[width] motion-safe:duration-200"}`} style={{ width: `${(100 * left) / OVER_MS}%` }}>{left > 0 && <RedBall className="absolute right-0 bottom-1 size-4" />}</div></div></div>
    {note && <p role="status" className="mt-3 font-bold tabular-nums">{summary(note, balls)}</p>}
    {problem && <p role="alert" className="mt-3 font-bold text-red">{problem}</p>}
  </section>;
}
