import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { DEFAULT_TEAMS } from "@krikbuzz/engine";
import { SLOT_MS, SLOW_MOTION } from "@krikbuzz/shared/stands";
import { StandsCanvas, COLOURS } from "./canvas.js";
import { type RunView, describeBall, loadRun, slotAt } from "./playback.js";
import { readTvDelayMs, useSession } from "../lib/storage.js";
import { useLive } from "../lib/useLive.js";
import { Chat } from "../ui/Chat.js";
import { BallLoader, Icon } from "../ui/Icon.js";
import { AuthForm, Sheet } from "../ui/Sheets.js";

const fixed = new URLSearchParams(location.search);
// Only files under /stands/ on this site; the default is the recorded run.
const asked = fixed.get("run");
const RUN_URL = asked && /^\/stands\/[\w.-]+\.json$/.test(asked) ? asked : "/stands/run.json";
const FIXED_BALL = fixed.has("ball") ? Number(fixed.get("ball")) : null;
const FIXED_MS = Number(fixed.get("ms") ?? 0);
const SHOW_PERF = fixed.has("perf");

const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const n = (v: number) => v.toLocaleString("en-GB");

export default function StandsPage() {
  const [view, setView] = useState<RunView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ball, setBall] = useState(FIXED_BALL ?? 0);
  const [playing, setPlaying] = useState(FIXED_BALL === null);
  const reduced = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const drawRef = useRef<StandsCanvas | null>(null);
  const clock = useRef({ base: 0, startedAt: 0 });
  const perf = useRef({ frames: 0, total: 0, worst: 0 });
  const [perfText, setPerfText] = useState("");

  useEffect(() => { loadRun(RUN_URL).then(setView, (e: unknown) => setError(e instanceof Error ? e.message : "the recorded run could not be read")); }, []);

  useEffect(() => {
    if (!view || !canvasRef.current || !boxRef.current) return;
    const draw = new StandsCanvas(canvasRef.current, view);
    drawRef.current = draw;
    const fit = () => draw.resize(boxRef.current!.clientWidth, Math.min(window.devicePixelRatio || 1, 2));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(boxRef.current);
    if (FIXED_BALL !== null) draw.show(Math.min(FIXED_BALL, view.run.balls.length - 1), FIXED_MS, !reduced);
    return () => { ro.disconnect(); drawRef.current = null; };
  }, [view, reduced]);

  useEffect(() => {
    if (!view || !playing) return;
    clock.current.startedAt = performance.now();
    let raf = 0;
    const tick = () => {
      const t0 = performance.now();
      const elapsed = clock.current.base + (t0 - clock.current.startedAt);
      const at = slotAt(elapsed, view.run.balls.length);
      drawRef.current?.show(at.ball, at.inSlot, !reduced);
      setBall((b) => (b === at.ball ? b : at.ball));
      if (SHOW_PERF) {
        const p = perf.current, ms = performance.now() - t0;
        p.frames++; p.total += ms; p.worst = Math.max(p.worst, ms);
        if (p.frames % 60 === 0) setPerfText(`${view.run.perHalf * 2} seats, ${p.frames} frames, average ${(p.total / p.frames).toFixed(2)} ms, worst ${p.worst.toFixed(1)} ms`);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); clock.current.base += performance.now() - clock.current.startedAt; };
  }, [view, playing, reduced]);

  const jump = (i: number) => {
    clock.current.base = i * SLOT_MS;
    clock.current.startedAt = performance.now();
    setBall(i);
    if (!playing) drawRef.current?.show(i, SLOT_MS, false);
  };

  if (error) return <Frame><p role="alert">{error}</p></Frame>;
  if (!view) return <Frame><BallLoader label="Loading the recorded run" /></Frame>;
  const s = view.stats[ball]!;
  const r = view.run;

  return (
    <Frame>
      <section className="rounded-[30px] p-5 md:p-7" style={{ background: COLOURS.night, color: "#E6EEE8" }}>
        <p style={{ color: COLOURS.lit }}>
          Recorded run, {date(r.recordedAt)}: {n(r.source.fans)} simulated fans on {r.source.servers} {r.source.servers === 1 ? "server" : "servers"}.
        </p>
        <p className="mt-0.5 mb-3" style={{ color: "#9AA89F" }}>Each dot is a seat. Each wave is shown at {SLOW_MOTION}x slow motion.</p>
        <div ref={boxRef} className="w-full">
          <canvas ref={canvasRef} role="img" aria-label={`Stadium seen from above, one dot per seat. ${describeBall(view, ball)}`} />
        </div>
        <dl className="my-3 flex flex-wrap gap-6">
          <Stat label="Fans connected" value={n(s.connected)} />
          <Stat label="Reconnecting" value={n(s.reconnecting)} />
          <Stat label="Slowest 1 in 100" value={s.p99Ms === null ? "–" : `${s.p99Ms} ms`} />
          <Stat label="Balls lost" value={n(view.lostSoFar[ball]!)} />
        </dl>
        <p aria-live="polite" className="sr-only">{describeBall(view, ball)}</p>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => setPlaying((p) => !p)} className="k-btn k-small bg-ivory/14 hover:bg-ivory/22">{playing ? "Pause" : "Play"}</button>
          <label className="flex min-w-0 items-center gap-3">Ball {ball + 1} of {r.balls.length}
            <input type="range" min={0} max={r.balls.length - 1} value={ball} onChange={(e) => jump(Number(e.target.value))} aria-label="Ball in the recorded run" className="min-h-11 min-w-0" style={{ accentColor: COLOURS.lit }} />
          </label>
        </div>
        {SHOW_PERF && <output className="mt-2 block" style={{ color: "#9AA89F" }}>{perfText}</output>}
      </section>
    </Frame>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto max-w-[900px] px-5 pt-4 pb-14 md:py-10">
    <Link to="/" className="inline-flex min-h-11 items-center gap-2 font-bold text-accent"><span className="rotate-180"><Icon name="arrow" size={18} /></span>Back to match</Link>
    <p className="k-tag mt-4 px-1">{DEFAULT_TEAMS[0].name} vs {DEFAULT_TEAMS[1].name}</p>
    <h1 className="k-headline mt-1 mb-6 px-1">The Stands</h1>
    {children}
    <StandsChat />
  </main>;
}

/** The fans in the stands talk to each other: the demo match's chat. */
function StandsChat() {
  const { state, clock, online, status } = useLive("demo", readTvDelayMs());
  const [session, setSession] = useSession();
  const [signingIn, setSigningIn] = useState(false);
  const serverNow = useCallback(() => clock?.now() ?? Date.now(), [clock]);
  return <div className="k-card mt-5">
    <Chat matchId="demo" session={session} live={state.chat} hidden={state.chatHidden} delayMs={state.delayMs} serverNow={serverNow} offline={!online} connected={status === "live"} signIn={() => setSigningIn(true)} onExpired={() => setSession(null)} />
    {signingIn && <Sheet title="Sign in" close={() => setSigningIn(false)} motion><AuthForm intent={null} onDone={(s) => { setSession(s); setSigningIn(false); }} /></Sheet>}
  </div>;
}
function Stat({ label, value }: { label: string; value: string }) {
  return <div><dt className="text-[14px]" style={{ color: "#9AA89F" }}>{label}</dt><dd className="k-num text-[28px]">{value}</dd></div>;
}
