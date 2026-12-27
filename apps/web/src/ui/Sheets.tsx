import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { factAddsUp, type Ball, type Bucket, type Fact, type Leader } from "@krikbuzz/shared";
import { ApiError, api, type Session } from "../lib/api.js";
import type { Prefs } from "../lib/storage.js";
import { describeBall, markOf, ordinal, plural } from "../lib/view.js";
import { BallLoader, Icon } from "./Icon.js";

export function Sheet({ title, close, children, motion }: { title: string; close: () => void; children: ReactNode; motion: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const trigger = document.activeElement;
    dialog?.showModal();
    return () => {
      if (dialog?.open) dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={ref} aria-labelledby="sheet-title" onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => { if (e.target === e.currentTarget) close(); }}
    className={`k-scroll fixed inset-x-0 top-auto bottom-0 m-0 mx-auto max-h-[87dvh] w-full max-w-[480px] overflow-y-auto rounded-t-[30px] bg-ground p-0 text-ink backdrop:bg-[#1c251e]/50 md:inset-y-0 md:my-auto md:h-fit md:rounded-[30px] ${motion ? "motion-safe:animate-[sheet-in_.2s_ease-out]" : ""}`}>
    <div className="p-6 pb-[max(28px,env(safe-area-inset-bottom))]">
      <div className="mb-5 flex items-start justify-between gap-4"><h2 id="sheet-title" className="pt-1.5 text-[26px] leading-[1.15]">{title}</h2><button type="button" className="k-btn k-soft k-small size-11 shrink-0 p-0!" aria-label="Close" onClick={close}><Icon name="close" size={18} /></button></div>
      {children}
    </div>
  </dialog>;
}

export function SyncForm({ delayMs, initialOver, onSync, onNudge, onLive }: {
  delayMs: number; initialOver: string; onSync: (over: string) => string | null; onNudge: (d: 1 | -1) => void; onLive: () => void;
}) {
  const [over, setOver] = useState(initialOver);
  const [problem, setProblem] = useState("");
  return <form onSubmit={(e) => { e.preventDefault(); setProblem(onSync(over) ?? ""); }} className="grid gap-5">
    <label className="grid" htmlFor="tv-over"><span className="sr-only">Over on your TV</span><input id="tv-over" inputMode="decimal" className="k-field" value={over} placeholder="11.2" maxLength={5} onChange={(e) => setOver(e.target.value)} /></label>
    <div className="flex items-center justify-between gap-2"><button type="button" className="k-btn k-soft" onClick={() => onNudge(-1)}>-1 s</button><p className="font-bold tabular-nums">{Math.round(delayMs / 1000)} s behind</p><button type="button" className="k-btn k-soft" onClick={() => onNudge(1)}>+1 s</button></div>
    {problem && <p role="alert" className="font-bold text-accent">{problem}</p>}
    <div className="grid grid-cols-2 gap-2"><button type="submit" className="k-btn k-primary">Sync to TV</button><button type="button" className="k-btn k-soft" onClick={onLive}>Go live</button></div>
  </form>;
}

const field = (form: FormData, name: string) => String(form.get(name) ?? "");

export function AuthForm({ intent, onDone }: { intent: Bucket | null; onDone: (session: Session) => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const email = field(form, "email").trim(), password = field(form, "password");
    setBusy(true); setProblem("");
    try {
      onDone(mode === "login" ? await api.login({ email, password }) : await api.signup({ email, password, name: field(form, "name").trim() }));
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : "Check your connection and try again.");
      setBusy(false);
    }
  }
  return <form onSubmit={(e) => void submit(e)} className="grid gap-4">
    {intent && <p>To save your pick: {intent} runs</p>}
    {mode === "register" && <label className="grid gap-2">Display name<input name="name" autoComplete="nickname" className="k-field" minLength={2} maxLength={32} required /></label>}
    <label className="grid gap-2">Email<input type="email" name="email" autoComplete="email" className="k-field" maxLength={254} required /></label>
    <label className="grid gap-2">Password<input type="password" name="password" autoComplete={mode === "register" ? "new-password" : "current-password"} minLength={8} maxLength={200} className="k-field" required /></label>
    {problem && <p role="alert" className="font-bold text-accent">{problem}</p>}
    <button type="submit" disabled={busy} className="k-btn k-primary">{busy ? "Connecting…" : mode === "login" ? "Sign in" : "Create account"}</button>
    <button type="button" className="k-btn k-soft" onClick={() => { setMode(mode === "login" ? "register" : "login"); setProblem(""); }}>{mode === "login" ? "Create an account instead" : "I already have an account"}</button>
  </form>;
}

type Ranking = { leaders: Leader[]; me: Leader | null };

/** This match or all time, refetched when the server says the table changed. */
export function useRanking(matchId: string, scope: "run" | "all", token: string | null, version: unknown) {
  const [data, setData] = useState<{ scope: string; value: Ranking } | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let cancelled = false;
    api.leaderboard(matchId, scope, token).then(
      (value) => { if (!cancelled) { setData({ scope, value }); setFailed(false); } },
      () => { if (!cancelled) setFailed(true); },
    );
    return () => { cancelled = true; };
  }, [matchId, scope, token, version, retry]);
  return { ranking: data?.scope === scope ? data.value : null, failed, retry: () => { setFailed(false); setRetry((n) => n + 1); } };
}

export function Leaderboard({ matchId, session, version }: { matchId: string; session: Session | null; version: unknown }) {
  const [scope, setScope] = useState<"run" | "all">("run");
  const { ranking, failed, retry } = useRanking(matchId, scope, session?.token ?? null, version);
  const me = ranking?.me ?? null;
  return <div className="grid gap-5">
    <div role="group" aria-label="Leaderboard period" className="grid grid-cols-2 gap-1 rounded-[18px] bg-[#455447]/10 p-1">{(["run", "all"] as const).map((period) => <button type="button" key={period} aria-pressed={scope === period} className={`min-h-11 cursor-pointer rounded-[14px] ${scope === period ? "bg-ivory font-bold text-accent" : ""}`} onClick={() => setScope(period)}>{period === "run" ? "This match" : "All time"}</button>)}</div>
    {failed ? <button type="button" className="k-btn k-soft" onClick={retry}>Couldn’t load rankings. Retry</button> :
      !ranking ? <BallLoader label="Loading rankings" /> : ranking.leaders.length ? <ol className="grid gap-1">{ranking.leaders.map((row) => { const mine = row.userId === session?.user.id; return <li key={row.userId} className={`grid grid-cols-[28px_1fr_auto] gap-2 rounded-[18px] px-4 py-3 ${mine ? "bg-ivory" : ""}`}><span className="tabular-nums">{row.rank}.</span><span className="wrap-anywhere">{row.name}{mine ? " (you)" : ""}</span><strong className="tabular-nums">{row.points} points</strong></li>; })}</ol> : <p>No results yet</p>}
    {me && ranking && !ranking.leaders.some((r) => r.userId === me.userId) && <p className="rounded-[18px] bg-char px-4 py-4 text-ondark">You: {ordinal(me.rank)}, {me.points} points</p>}
  </div>;
}

/** The balls a number in an answer was counted from. */
export function Receipts({ fact, text, matchId, balls, onShow }: { fact: Fact; text: string; matchId: string; balls: Ball[]; onShow: (seq: number) => void }) {
  const [rows, setRows] = useState<Ball[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const have = new Map(balls.map((b) => [b.seq, b]));
    const found = fact.seqs.flatMap((s) => have.get(s) ?? []);
    if (found.length === fact.seqs.length) { setRows(found); return; }
    let cancelled = false;
    api.balls(matchId, Math.max(1, Math.min(...fact.seqs) - 1)).then(
      (r) => { if (!cancelled) setRows(r.balls.filter((b) => fact.seqs.includes(b.seq))); },
      () => { if (!cancelled) setFailed(true); },
    );
    return () => { cancelled = true; };
    // The list is read once when the sheet opens; new balls do not change what the answer counted.
  }, [fact, matchId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (failed) return <p>Couldn’t load those balls.</p>;
  if (!rows) return <BallLoader label="Loading the balls" />;
  const addsUp = factAddsUp(fact, new Map(rows.map((b) => [b.seq, b])));
  const visible = new Set(balls.map((b) => b.seq));
  return <div className="grid gap-5">
    <div className="k-scroll max-h-[48dvh] overflow-y-auto">
      {[...new Set(rows.map((b) => `${b.innings}.${b.over}`))].map((key) => <section key={key} className="pb-5">
        <h3 className="k-tag text-accent">Over {key.split(".")[1]}</h3>
        <ul>{rows.filter((b) => `${b.innings}.${b.over}` === key).map((b) => <li key={b.seq} className="grid grid-cols-[38px_1fr_auto] gap-3 py-2"><span>{b.overLabel}</span><span>{describeBall(b)}</span><strong>{markOf(b)}</strong></li>)}</ul>
      </section>)}
    </div>
    <p className="font-bold">{text}, from {plural(rows.length, "ball")}.{fact.calc !== "none" && (addsUp ? " Your phone added them up: it matches." : " These balls do not add up to that.")}</p>
    {rows[0] && visible.has(rows[0].seq) && <button type="button" className="k-btn k-primary" onClick={() => onShow(rows[0]!.seq)}>Show in feed <Icon name="arrow" size={16} /></button>}
  </div>;
}

type Alerts = { on: boolean; paused: boolean; busy: boolean; problem: string; toggle: () => void } | null;

export function Settings({ prefs, onToggle, onTunnel, alerts }: { prefs: Prefs; onToggle: (key: keyof Prefs) => void; onTunnel: (() => void) | null; alerts: Alerts }) {
  const rows = [{ key: "announce", label: "Announce every ball" }, { key: "reduce", label: "Reduce motion" }, { key: "silent", label: "Radio captions only" }] as const;
  return <div className="grid gap-2">
    {rows.map((s) => <label key={s.key} className="k-row"><span>{s.label}</span><input type="checkbox" checked={prefs[s.key]} onChange={() => onToggle(s.key)} className={`k-switch ${prefs.reduce ? "k-still" : ""}`} /></label>)}
    {alerts && <label className="k-row"><span>Wicket alerts</span><input type="checkbox" checked={alerts.on && !alerts.paused} disabled={alerts.busy || alerts.paused} onChange={alerts.toggle} className={`k-switch ${prefs.reduce ? "k-still" : ""}`} /></label>}
    {alerts?.paused && <p>Wicket alerts are off while TV Sync is on, so they don’t spoil your TV.</p>}
    {alerts?.problem && <p role="alert">{alerts.problem}</p>}
    {onTunnel && <button type="button" className="k-btn k-soft mt-2" onClick={onTunnel}>Simulate lost signal</button>}
  </div>;
}
