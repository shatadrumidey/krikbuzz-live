import { useEffect, useMemo, useRef, useState } from "react";
import { SLOT_MS, SLOW_MOTION } from "@krikbuzz/shared/stands";
import { StandsCanvas, COLOURS } from "./canvas.js";
import { type RunView, describeBall, loadRun, slotAt } from "./playback.js";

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
  if (!view) return <Frame><p>Loading the recorded run…</p></Frame>;
  const s = view.stats[ball]!;
  const r = view.run;

  return (
    <Frame>
      <h1 style={{ fontSize: 28, margin: 0 }}>The Stands</h1>
      <p style={{ margin: "4px 0 0", color: COLOURS.lit }}>
        Recorded run, {date(r.recordedAt)}: {n(r.source.fans)} simulated fans on {r.source.servers} {r.source.servers === 1 ? "server" : "servers"}.
      </p>
      <p style={{ margin: "2px 0 12px", color: "#9AA89F" }}>Each dot is a seat. Each wave is shown at {SLOW_MOTION}x slow motion.</p>
      <div ref={boxRef} style={{ width: "100%", maxWidth: 1100 }}>
        <canvas ref={canvasRef} role="img" aria-label={`Stadium seen from above, one dot per seat. ${describeBall(view, ball)}`} />
      </div>
      <dl style={{ display: "flex", gap: 24, flexWrap: "wrap", margin: "12px 0" }}>
        <Stat label="Fans connected" value={n(s.connected)} />
        <Stat label="Reconnecting" value={n(s.reconnecting)} />
        <Stat label="Slowest 1 in 100" value={s.p99Ms === null ? "–" : `${s.p99Ms} ms`} />
        <Stat label="Balls lost" value={n(view.lostSoFar[ball]!)} />
      </dl>
      <p aria-live="polite" style={{ position: "absolute", left: -9999 }}>{describeBall(view, ball)}</p>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <button onClick={() => setPlaying((p) => !p)} style={btn}>{playing ? "Pause" : "Play"}</button>
        <label>Ball {ball + 1} of {r.balls.length}{" "}
          <input type="range" min={0} max={r.balls.length - 1} value={ball} onChange={(e) => jump(Number(e.target.value))} aria-label="Ball in the recorded run" />
        </label>
      </div>
      {SHOW_PERF && <output style={{ display: "block", marginTop: 8, color: "#9AA89F" }}>{perfText}</output>}
    </Frame>
  );
}

const btn = { background: "transparent", color: COLOURS.lit, border: `1px solid ${COLOURS.lit}`, padding: "6px 14px", font: "inherit", cursor: "pointer", borderRadius: 4 } as const;

function Frame({ children }: { children: React.ReactNode }) {
  return <main style={{ background: COLOURS.night, color: "#E6EEE8", minHeight: "100vh", padding: 16, boxSizing: "border-box" }}>{children}</main>;
}
function Stat({ label, value }: { label: string; value: string }) {
  return <div><dt style={{ fontSize: 14, color: "#9AA89F" }}>{label}</dt><dd style={{ margin: 0, fontSize: 28, fontWeight: 600 }}>{value}</dd></div>;
}
