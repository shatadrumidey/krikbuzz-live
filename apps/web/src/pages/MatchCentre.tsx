import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { chipLabel, headline } from "@krikbuzz/client-core";
import { DEFAULT_TEAMS } from "@krikbuzz/engine";
import type { Ball, Bucket, Fact } from "@krikbuzz/shared";
import { ApiError, api, type Session } from "../lib/api.js";
import { TV_KEY, readTvDelayMs, usePrefs, useSession, writeTvDelayMs, type Prefs } from "../lib/storage.js";
import { useLive } from "../lib/useLive.js";
import { useRadio } from "../lib/useRadio.js";
import { currentRun, ordinal, outcomeOf, oversOf, type Outcome, type Pick } from "../lib/view.js";
import { Ask } from "../ui/Ask.js";
import { Board } from "../ui/Board.js";
import { Chat } from "../ui/Chat.js";
import { BallLoader, Icon, tabs, type Tab } from "../ui/Icon.js";
import { BallTrack, Feed, Scorecard } from "../ui/Panels.js";
import { Prediction } from "../ui/Prediction.js";
import { AuthForm, Leaderboard, Receipts, Settings, Sheet, SyncForm, useRanking } from "../ui/Sheets.js";
import { useWicketAlerts } from "../lib/push.js";
import { NotFound } from "./NotFound.js";

const TEAMS = [DEFAULT_TEAMS[0].name, DEFAULT_TEAMS[1].name] as const;
const ANIMATE_IF_NEWER_MS = 5000;
const TUNNEL_MS = 12_000;
/** Long enough for the longest animation, so the next live ball does not cut a replay off. */
const REPLAY_MS = 3000;
/** Keeps replay cues apart from live ones, so the same number never means two animations. */
const REPLAY_CUE = 1_000_000;

type View = "sync" | "menu" | "settings" | "auth" | "leaderboard" | "evidence";

/** `cue` goes up each time the newest ball should be animated: not for catch-up balls, only for one that just happened. */
function useCue(last: Ball | undefined, delayMs: number, serverNow: () => number) {
  const [cue, setCue] = useState({ seq: 0, serial: 0 });
  const prior = useRef(0);
  useEffect(() => {
    if (!last || prior.current === last.seq) return;
    const next = prior.current > 0 && last.seq === prior.current + 1 && serverNow() - delayMs - Date.parse(last.bowledAt) < ANIMATE_IF_NEWER_MS;
    prior.current = last.seq;
    setCue((old) => (next ? { seq: last.seq, serial: old.serial + 1 } : { seq: 0, serial: old.serial }));
  }, [last, delayMs, serverNow]);
  return last && cue.seq === last.seq ? cue.serial : 0;
}

/** The fan's own picks, kept by the server, plus the ones just made on this phone. */
function usePicks(matchId: string, session: Session | null, onExpired: () => void) {
  const [picks, setPicks] = useState<Pick[]>([]);
  useEffect(() => {
    setPicks([]);
    if (!session) return;
    let cancelled = false;
    api.myPredictions(matchId, session.token).then(
      (r) => { if (!cancelled) setPicks(r.predictions); },
      (e: unknown) => { if (!cancelled && e instanceof ApiError && e.status === 401) onExpired(); },
    );
    return () => { cancelled = true; };
  }, [matchId, session, onExpired]);
  return [picks, setPicks] as const;
}

export default function MatchCentre() {
  const matchId = useParams().id ?? "demo";
  return <Centre key={matchId} matchId={matchId} />;
}

function Centre({ matchId }: { matchId: string }) {
  const live = useLive(matchId, readTvDelayMs());
  const { state, store, conn } = live;
  const delayMs = state.delayMs;
  const serverNow = useCallback(() => live.clock?.now() ?? Date.now(), [live.clock]);
  const [session, setSession] = useSession();
  const [prefs, setPrefs] = usePrefs();
  const [active, setActive] = useState<Tab>("Feed");
  const [tapped, setTapped] = useState<Tab | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [intent, setIntent] = useState<Bucket | null>(null);
  const [busy, setBusy] = useState(false);
  const [pickProblem, setPickProblem] = useState("");
  const [chosenInnings, setChosenInnings] = useState<1 | 2 | null>(null);
  const [jump, setJump] = useState<number | null>(null);
  const [evidence, setEvidence] = useState<{ fact: Fact; text: string } | null>(null);
  const [replay, setReplay] = useState<{ ball: Ball; serial: number } | null>(null);
  const [tunnel, setTunnel] = useState(false);
  const tunnelTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearJump = useCallback(() => setJump(null), []);
  const close = () => { setView(null); setIntent(null); };

  const balls = useMemo(() => currentRun(state.balls), [state.balls]);
  const last = balls[balls.length - 1];
  const innings: 1 | 2 = last?.innings === 2 ? chosenInnings ?? 2 : 1;
  const inningsBalls = useMemo(() => balls.filter((b) => b.innings === innings), [balls, innings]);
  const summaries = useMemo(() => {
    const mine = state.summaries.filter((s) => s.runId === last?.runId);
    return [...new Map(mine.map((s) => [s.innings, s])).values()].sort((a, b) => b.innings - a.innings);
  }, [state.summaries, last?.runId]);

  const expired = useCallback(() => setSession(null), [setSession]);
  const [picks, setPicks] = usePicks(matchId, session, expired);
  const cue = useCue(last, delayMs, serverNow);
  const radio = useRadio(state, prefs.silent);
  const alerts = useWicketAlerts(matchId, delayMs > 0, session?.token ?? null);
  const { ranking } = useRanking(matchId, "run", session?.token ?? null, state.leaders);
  const offline = tunnel || !live.online || live.status === "reconnecting";
  const shownBall = replay?.ball ?? last;

  useEffect(() => {
    if (!replay) return;
    const timer = setTimeout(() => setReplay(null), REPLAY_MS);
    return () => clearTimeout(timer);
  }, [replay]);
  useEffect(() => {
    const score = headline(state);
    document.title = score ? `${score} · Krikbuzz` : "Krikbuzz";
  }, [state]);
  useEffect(() => () => { if (tunnelTimer.current) clearTimeout(tunnelTimer.current); }, []);
  // "Use this delay" on the Pretend TV tab moves this one.
  useEffect(() => {
    const sync = (e: StorageEvent) => { if (e.key === TV_KEY) store?.setDelay(readTvDelayMs()); };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [store]);

  if (live.status === "not_found") return <NotFound />;

  async function predict(over: { innings: 1 | 2; over: number }, bucket: Bucket, as: Session | null = session) {
    if (!as) { setIntent(bucket); setView("auth"); return; }
    setBusy(true); setPickProblem("");
    try {
      const { prediction } = await api.predict(matchId, as.token, { ...over, bucket });
      setPicks((old) => [prediction, ...old]);
    } catch (error) {
      setPickProblem(error instanceof Error ? error.message : "Couldn’t save your choice.");
      if (error instanceof ApiError && error.status === 401) expired();
    } finally { setBusy(false); }
  }

  function signedIn(next: Session) {
    setSession(next);
    close();
    if (!intent || !last) return;
    // The over may have moved on while the fan was typing; the pick goes to the one open now.
    const over = last.inningsEnd && last.innings === 1 ? { innings: 2 as const, over: 1 } : { innings: last.innings, over: last.over + 1 };
    void predict(over, intent, next);
  }

  const setTv = (change: () => void) => { change(); if (store) writeTvDelayMs(store.delayMs); };
  const syncTv = (over: string): string | null => {
    const result = store?.syncToTv(over);
    if (!result) return "Still connecting.";
    if (!result.ok) return result.message;
    writeTvDelayMs(result.delayMs);
    close();
    return null;
  };

  function selectTab(tab: Tab) {
    setActive(tab);
    // On phones the panels sit under the score, so a dock tap brings the chosen one into view
    if (window.matchMedia("(max-width: 767px)").matches) requestAnimationFrame(() => document.getElementById("match-panels")?.scrollIntoView({ behavior: prefs.reduce ? "auto" : "smooth", block: "start" }));
  }

  function preview(result: Outcome) {
    const ball = [...balls].reverse().find((b) => outcomeOf(b) === result);
    if (!ball) return;
    close();
    window.scrollTo({ top: 0 });
    setReplay((old) => ({ ball, serial: (old?.serial ?? 0) + 1 }));
  }

  function simulateTunnel() {
    if (!conn) return;
    close();
    setTunnel(true);
    conn.stop();
    tunnelTimer.current = setTimeout(() => { setTunnel(false); conn.start(); }, TUNNEL_MS);
  }

  // "Listen" plays the voices' summary of the latest finished over, when this match has one.
  const latestClip = radio.latest;
  const listenMissed = latestClip ? () => radio.play(latestClip) : null;
  const togglePref = (key: keyof Prefs) => setPrefs({ ...prefs, [key]: !prefs[key] });
  const standing = ranking?.me && delayMs === 0 ? `${ordinal(ranking.me.rank)}, ${ranking.me.points} points` : "";
  const chip = chipLabel(delayMs);
  const extendedFeed = jump !== null || active === "Feed";
  const titles: Record<View, string> = {
    sync: "What over is your TV showing?", auth: "Sign in", leaderboard: "Leaderboard", settings: "Settings",
    evidence: evidence ? `The balls behind ${evidence.text}` : "Receipts", menu: "Menu",
  };

  return <main data-still={prefs.reduce || undefined} className="mx-auto min-h-dvh max-w-[1200px] px-5 pb-[calc(116px+env(safe-area-inset-bottom))] md:px-8 md:pb-16">
    {prefs.announce && last && <p className="sr-only" aria-live="polite" aria-atomic="true">{last.overLabel}: {state.commentary[last.seq] ?? ""} {last.score.runs} for {last.score.wickets}.</p>}
    <header className="flex items-center justify-between gap-2 pt-4 pb-6 md:pt-8 md:pb-10">
      <div className="flex items-center gap-1">
        <button type="button" onClick={() => setView("menu")} aria-label="Open match menu" data-open={view === "menu" || undefined} className="k-stumps -ml-2.5 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-[#455447]/10"><Icon name="menu" size={24} /></button>
        <Link to="/" className="flex min-h-11 items-center text-[22px] font-bold text-accent">Krikbuzz</Link>
      </div>
      <div className="flex items-center gap-1">
        <button type="button" onClick={() => setView("sync")} aria-label={`TV Sync: ${chip}`} className="k-btn k-small rounded-full bg-ivory px-3.5! whitespace-nowrap hover:bg-white"><span className="size-2 rounded-full bg-accent" />{chip}</button>
        <button type="button" onClick={() => setView(session ? "menu" : "auth")} className="-mr-2 min-h-11 cursor-pointer truncate px-2 font-bold whitespace-nowrap text-accent max-sm:max-w-[92px]">{session ? session.user.name.split(/\s/)[0]!.slice(0, 14) : "Sign in"}</button>
      </div>
    </header>

    {offline && <div role="status" className="k-note mb-6">{last ? `Offline at ${oversOf(last.score.legalBalls)}` : "Offline"}. Reconnecting.</div>}
    {!offline && state.missed && <div role="status" className="k-note mb-6 flex items-center justify-between gap-4 py-1.5!">
      <span>{state.missed.text}</span>
      <span className="flex gap-4">{listenMissed && <button type="button" className="min-h-11 cursor-pointer font-bold text-accent" onClick={listenMissed}>Listen</button>}
        <button type="button" aria-label="Dismiss" className="min-h-11 cursor-pointer text-accent" onClick={() => store?.dismissMissed()}><Icon name="close" size={16} /></button></span>
    </div>}

    {!last || !shownBall ? <div className="mt-24"><BallLoader label="Loading the match" /><p className="mt-3 text-center">{matchId === "demo" ? "Loading the match" : "Waiting for the first ball"}</p></div> : <>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-[minmax(0,1fr)_minmax(320px,400px)] md:items-stretch md:gap-5 lg:gap-8">
        <Board ball={last} shown={shownBall} teams={TEAMS} cue={replay ? REPLAY_CUE + replay.serial : cue} reduce={prefs.reduce} radio={radio.on} toggleRadio={radio.toggle} caption={radio.caption} />
        <div className="grid min-w-0 content-start gap-5">
          <BallTrack balls={balls} cue={cue} />
          <Prediction balls={balls} picks={picks} delayMs={delayMs} offline={offline} serverNow={serverNow} busy={busy} problem={pickProblem} reduce={prefs.reduce} onPick={(over, bucket) => void predict(over, bucket)} />
          <button type="button" className="k-btn k-olive w-full justify-between! px-6! text-left" onClick={() => setView("leaderboard")}><span className="flex items-center gap-3"><Icon name="trophy" size={20} /> Leaderboard</span><span className="flex items-center gap-3 font-bold">{standing}<Icon name="arrow" size={18} /></span></button>
        </div>
      </div>
      <div id="match-panels" className="mt-5 scroll-mt-5 md:grid md:grid-cols-2 md:items-stretch md:gap-5 lg:grid-cols-[1.1fr_.85fr_1.1fr]">
        <div id="match-feed" aria-labelledby="tab-feed" className={`${extendedFeed ? "" : "hidden"} k-card min-w-0 max-md:min-h-[calc(100dvh-136px)] md:block`}>
          <Feed balls={balls} commentary={state.commentary} summaries={summaries} cue={cue} jump={jump} onJump={clearJump} {...(state.missed && listenMissed ? { catchUp: listenMissed } : {})} />
        </div>
        <div id="match-score" aria-labelledby="tab-score" className={`${active === "Score" ? "" : "hidden"} k-card min-w-0 max-md:min-h-[calc(100dvh-136px)] md:block`}>
          <Scorecard balls={inningsBalls} innings={innings} onSwitch={last.innings === 2 ? () => setChosenInnings(innings === 2 ? 1 : 2) : null} />
        </div>
        <div className={`${active === "Chat" || active === "Ask" ? "" : "hidden"} k-card min-w-0 max-md:min-h-[calc(100dvh-136px)] md:block md:max-lg:col-span-2`}>
          <div role="group" aria-label="Choose Chat or Ask" className="mb-3 hidden grid-cols-2 gap-1 rounded-[18px] bg-[#455447]/10 p-1 md:grid">
            {(["Chat", "Ask"] as const).map((tab) => { const on = tab === "Ask" ? active === "Ask" : active !== "Ask"; return <button key={tab} type="button" aria-pressed={on} onClick={() => selectTab(tab)} className={`min-h-11 cursor-pointer rounded-[14px] ${on ? "bg-ivory font-bold text-accent" : ""}`}>{tab}</button>; })}
          </div>
          <div id="match-chat" aria-labelledby="tab-chat" className={active === "Ask" ? "hidden" : ""}>
            <Chat matchId={matchId} session={session} live={state.chat} hidden={state.chatHidden} delayMs={delayMs} serverNow={serverNow} offline={offline} connected={live.status === "live"} signIn={() => setView("auth")} onExpired={expired} />
          </div>
          <div id="match-ask" aria-labelledby="tab-ask" className={active === "Ask" ? "" : "hidden"}>
            <Ask matchId={matchId} session={session} delayed={delayMs > 0} signIn={() => setView("auth")} goLive={() => setTv(() => store?.goLive())} onFact={(fact, text) => { setEvidence({ fact, text }); setView("evidence"); }} onExpired={expired} />
          </div>
        </div>
      </div>
      <nav aria-label="Match navigation" role="tablist" onKeyDown={(event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const next = tabs[event.key === "Home" ? 0 : event.key === "End" ? 3 : (tabs.indexOf(active) + (event.key === "ArrowLeft" ? -1 : 1) + 4) % 4]!;
        selectTab(next);
        document.getElementById(`tab-${next.toLowerCase()}`)?.focus({ preventScroll: true });
      }} className="fixed inset-x-5 bottom-[max(12px,env(safe-area-inset-bottom))] z-30 mx-auto grid h-[70px] max-w-[460px] grid-cols-4 rounded-[26px] bg-ivory/80 px-2 shadow-[0_12px_28px_-14px_rgb(44_58_46/.4)] backdrop-blur-[22px] md:hidden">
        {tabs.map((tab) => <button type="button" key={tab} role="tab" id={`tab-${tab.toLowerCase()}`} aria-controls={`match-${tab.toLowerCase()}`} aria-selected={active === tab} data-tapped={tapped === tab || undefined} tabIndex={active === tab ? 0 : -1} onClick={() => { setTapped(tab); selectTab(tab); }} className={`k-dock flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-[18px] text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-red ${active === tab ? "text-accent" : ""}`}><span className={`grid size-9 place-items-center rounded-full ${active === tab ? (tab === "Feed" ? "bg-red text-ivory" : "bg-moss text-ondark") : tab === "Feed" ? "text-red" : ""}`}><Icon name={tab} filled={active === tab} size={21} /></span>{tab}</button>)}
      </nav>
    </>}

    {view && <Sheet key={view} title={titles[view]} close={close} motion={!prefs.reduce}>
      {view === "sync" && <SyncForm delayMs={delayMs} initialOver={last?.overLabel ?? ""} onSync={syncTv} onNudge={(d) => setTv(() => store?.nudge(d))} onLive={() => { setTv(() => store?.goLive()); close(); }} />}
      {view === "auth" && <AuthForm intent={intent} onDone={signedIn} />}
      {view === "leaderboard" && <Leaderboard matchId={matchId} session={session} version={state.leaders} />}
      {view === "evidence" && evidence && <Receipts fact={evidence.fact} text={evidence.text} matchId={matchId} balls={balls} onShow={(seq) => { close(); selectTab("Feed"); setJump(seq); }} />}
      {view === "settings" && <Settings prefs={prefs} onToggle={togglePref} onTunnel={conn && !tunnel ? simulateTunnel : null}
        alerts={alerts.available ? { on: alerts.on, paused: delayMs > 0, busy: alerts.busy, problem: alerts.problem, toggle: () => { if (!alerts.on && !session) setView("auth"); else void alerts.change(!alerts.on); } } : null} />}
      {view === "menu" && <div className="grid gap-2">
        <Link to="/stands" className="k-row">The Stands <Icon name="arrow" size={18} /></Link>
        <a href="/pretend-tv" target="_blank" rel="noreferrer" className="k-row">Pretend TV <Icon name="arrow" size={18} /></a>
        <button type="button" className="k-row" onClick={() => setView("settings")}>Settings <Icon name="arrow" size={18} /></button>
        <p className="k-tag mt-4 mb-1">Replay</p>
        <div className="grid grid-cols-3 gap-2">{([{ result: 4, label: "Four" }, { result: 6, label: "Six" }, { result: "W", label: "Wicket" }] as const).map((item) => <button key={item.label} type="button" className="k-btn k-soft px-2!" disabled={!balls.some((b) => outcomeOf(b) === item.result)} onClick={() => preview(item.result)}>{item.label}</button>)}</div>
        {session && <button type="button" className="k-btn font-bold text-accent" onClick={() => { setSession(null); close(); }}>Sign out</button>}
      </div>}
    </Sheet>}
  </main>;
}
