import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { ChatMessage } from "@krikbuzz/shared";
import { ApiError, api, type Session } from "../lib/api.js";
import { BallLoader, Icon, RedBall } from "./Icon.js";

const MAX_CHARS = 280;
const COUNT_FROM = 200;
const KEPT = 50;
const time = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export function useCountdown() {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!left) return;
    const timer = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);
  return [left, setLeft] as const;
}

export function Chat({ matchId, session, live, hidden, delayMs, serverNow, offline, connected, signIn, onExpired }: {
  matchId: string; session: Session | null; live: ChatMessage[]; hidden: number; delayMs: number; serverNow: () => number;
  offline: boolean; connected: boolean; signIn: () => void; onExpired: () => void;
}) {
  const [history, setHistory] = useState<ChatMessage[] | null>(null);
  const [own, setOwn] = useState<ChatMessage[]>([]);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [held, setHeld] = useState<ChatMessage[] | null>(null);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState("");
  const [problem, setProblem] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [wait, setWait] = useCountdown();
  const [bowled, setBowled] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  // Loaded again after a reconnect, which is how messages sent while we were away arrive.
  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    api.chat(matchId).then(
      (r) => { if (!cancelled) { setHistory(r.messages); setFailed(false); } },
      () => { if (!cancelled) setFailed(true); },
    );
    return () => { cancelled = true; };
  }, [matchId, connected, retry]);

  useEffect(() => { setHeld(null); }, [delayMs]);

  const messages = useMemo(() => {
    const cutoff = serverNow() - delayMs;
    const old = (history ?? []).filter((m) => delayMs === 0 || Date.parse(m.createdAt) <= cutoff);
    const all = new Map([...old, ...live, ...(delayMs === 0 ? own : [])].map((m) => [m.id, m]));
    return [...all.values()].sort((a, b) => Number(a.id) - Number(b.id)).slice(-KEPT);
  }, [history, live, own, delayMs, serverNow]);

  const known = held ?? messages;
  const unread = held ? messages.filter((m) => !held.some((o) => o.id === m.id)).length : 0;
  useEffect(() => { if (box.current && !held) box.current.scrollTop = box.current.scrollHeight; }, [messages, pending, held]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || !session || pending || wait || offline) return;
    setProblem(""); setConfirmation(""); setPending(text); setBowled((n) => n + 1);
    try {
      const { message } = await api.say(matchId, session.token, text);
      setDraft((old) => (old.trim() === text ? "" : old));
      setConfirmation(delayMs ? "Sent. Held for TV Sync." : "Message sent.");
      setOwn((old) => [...old, message].slice(-KEPT));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Couldn’t send. Try again.");
      if (error instanceof ApiError && error.status === 429) setWait(error.retryAfter || 10);
      if (error instanceof ApiError && error.status === 401) onExpired();
    } finally { setPending(""); }
  }

  return <section className="flex min-w-0 flex-col gap-3">
    <h2 className="sr-only">Match chat</h2>
    {delayMs > 0 && <p className="text-[15px]">Chat follows your TV delay.</p>}
    {unread > 0 && <button type="button" className="k-btn k-soft k-small self-start" onClick={() => setHeld(null)}>{unread} new {unread === 1 ? "message" : "messages"}</button>}
    <div ref={box} tabIndex={0} aria-label="Match messages" onScroll={(e) => {
      const el = e.currentTarget;
      if (el.scrollHeight - el.scrollTop - el.clientHeight > 36) setHeld((old) => old ?? messages);
      else setHeld(null);
    }} className="k-scroll max-h-[max(300px,calc(100dvh-440px))] min-h-[72px] space-y-2.5 overflow-y-auto [overflow-anchor:none] md:max-h-[360px]">
      {hidden > 0 && <p className="font-bold">+{hidden} more messages</p>}
      {history === null && !failed && !offline && <BallLoader label="Connecting" />}
      {failed && !offline && <button type="button" className="k-btn k-soft" onClick={() => { setFailed(false); setRetry((n) => n + 1); }}>Couldn’t load chat. Retry</button>}
      {offline && <p className="text-[15px]">Chat reconnects when you’re online.</p>}
      {history !== null && !known.length && !pending && <p className="text-[15px]">No messages yet</p>}
      {known.map((m) => <article key={m.id} className="rounded-[18px] bg-[#eff1ea] px-4 py-3">
        <div className="flex justify-between gap-2"><strong className="wrap-anywhere">{m.name}</strong><time dateTime={m.createdAt} className="shrink-0 text-[13px] leading-6">{time.format(new Date(m.createdAt))}</time></div>
        <p className="mt-0.5 wrap-anywhere whitespace-pre-wrap">{m.text}</p>
      </article>)}
      {pending && session && <p role="status" className="rounded-[18px] bg-tint px-4 py-3">{session.user.name}: {pending} <strong>· Sending</strong></p>}
    </div>
    {session ? <form className="mt-1" onSubmit={(e) => void send(e)}>
      <div className="flex items-end gap-2"><textarea rows={2} aria-label="Chat message" placeholder="Talk cricket…" maxLength={MAX_CHARS} value={draft} onChange={(e) => { setDraft(e.target.value); setProblem(""); }} onKeyDown={(e) => {
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          e.currentTarget.form?.requestSubmit();
        }} enterKeyHint="send" className="k-field flex-1 resize-none py-3.5" />
        <div className="relative">{bowled > 0 && <span key={bowled} className="k-bowled"><RedBall className="size-full" /></span>}<button type="submit" disabled={!draft.trim() || !!pending || wait > 0 || offline} aria-label={wait > 0 ? `Try sending again in ${wait} seconds` : "Send message"} className="k-btn k-primary k-icon">{wait > 0 ? `${wait}s` : <Icon name="send" size={21} />}</button></div>
      </div>
      {(problem || confirmation || draft.length > COUNT_FROM) && <div className={`mt-2 flex justify-between gap-3 px-1 text-[14px] ${!problem && !delayMs && draft.length <= COUNT_FROM ? "sr-only" : ""}`}><span>{problem ? <span role="alert" className="font-bold text-accent">{problem}</span> : confirmation ? <span role="status">{confirmation}</span> : null}</span>{draft.length > COUNT_FROM && <span className="shrink-0 tabular-nums">{draft.length}/{MAX_CHARS}</span>}</div>}
    </form> : <button type="button" onClick={signIn} className="k-btn k-primary w-full">Sign in to chat</button>}
  </section>;
}
