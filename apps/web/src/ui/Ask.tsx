import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Fact } from "@krikbuzz/shared";
import { ApiError, api, type AskAnswer, type Session } from "../lib/api.js";
import { useCountdown } from "./Chat.js";
import { Icon } from "./Icon.js";

/** The part of the browser's speech recognition used here. Chrome, Edge and Safari have it under this or a prefixed name. */
type Recognition = {
  lang: string; start(): void; abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type RecognitionWindow = { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
const SPEECH_LANG = "en-IN";
const Speech = typeof window === "undefined" ? undefined : (window as unknown as RecognitionWindow).SpeechRecognition ?? (window as unknown as RecognitionWindow).webkitSpeechRecognition;

const PROMPTS = ["What is the score?", "Who is the top scorer?", "Who has taken the most wickets?"];

export function Ask({ matchId, session, delayed, signIn, goLive, onFact, onExpired }: {
  matchId: string; session: Session | null; delayed: boolean; signIn: () => void; goLive: () => void;
  onFact: (fact: Fact, text: string) => void; onExpired: () => void;
}) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<AskAnswer | null>(null);
  const [thinking, setThinking] = useState(false);
  const [problem, setProblem] = useState("");
  const [wait, setWait] = useCountdown();

  const [listening, setListening] = useState(false);
  const mic = useRef<Recognition | null>(null);
  useEffect(() => () => mic.current?.abort(), []);

  function listen() {
    if (!Speech) return;
    if (listening) { mic.current?.abort(); return; }
    const r = new Speech();
    mic.current = r;
    r.lang = SPEECH_LANG;
    r.onresult = (e) => { const said = e.results[0]?.[0]?.transcript ?? ""; if (said) void ask(said); };
    r.onerror = (e) => {
      if (e.error === "aborted") return;
      setProblem(e.error === "not-allowed" ? "Allow the microphone to ask by voice." : "Couldn’t hear that. Try again, or type it.");
    };
    r.onend = () => setListening(false);
    setProblem(""); setListening(true);
    r.start();
  }

  async function ask(text: string) {
    if (!session) { signIn(); return; }
    if (!text.trim() || wait || thinking) return;
    setQuestion(text); setThinking(true); setProblem(""); setAnswer(null);
    try {
      setAnswer(await api.ask(matchId, session.token, text.trim()));
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) setWait(error.retryAfter || 10);
      else setProblem(error instanceof Error ? error.message : "Try again in a moment.");
      if (error instanceof ApiError && error.status === 401) onExpired();
    } finally { setThinking(false); }
  }

  /** The answer with each number as a button that opens the balls behind it. */
  function parts(a: AskAnswer): ReactNode[] {
    const out: ReactNode[] = [];
    let cursor = 0;
    for (const f of [...a.facts].sort((x, y) => (x.start ?? 0) - (y.start ?? 0))) {
      if (f.start === undefined || f.end === undefined || !f.seqs.length) continue;
      const text = a.answer.slice(f.start, f.end);
      out.push(a.answer.slice(cursor, f.start), <button key={f.slot} type="button" className="min-h-11 min-w-11 cursor-pointer px-1 text-center font-bold text-accent underline decoration-accent/40 decoration-2 underline-offset-4" onClick={(e) => { e.currentTarget.focus(); onFact(f, text); }} aria-label={`Show the balls behind ${text}`}>{text}</button>);
      cursor = f.end;
    }
    out.push(a.answer.slice(cursor));
    return out;
  }

  const rows = (items: string[]) => <div className="grid gap-2">{items.map((p) => <button key={p} type="button" disabled={wait > 0 || delayed} onClick={() => void ask(p)} className="k-row disabled:opacity-45"><span>{p}</span><Icon name="arrow" size={18} /></button>)}</div>;

  return <section className="flex min-w-0 flex-col gap-3">
    <h2 className="sr-only">Ask the match</h2>
    {/* An answer is about the live match, which a fan behind the TV has not seen yet. */}
    {delayed && <div className="k-note flex items-center justify-between gap-3 py-1.5!"><span>Ask needs live mode</span><button type="button" className="min-h-11 cursor-pointer font-bold text-accent" onClick={goLive}>Go live</button></div>}
    {rows(PROMPTS)}
    <div aria-live="polite">
      {wait > 0 && <p className="font-bold">Try again in {wait} s.</p>}
      {listening && <p>Listening…</p>}
      {thinking && <p>Thinking…</p>}
      {problem && <p role="alert" className="font-bold text-accent">{problem}</p>}
      {!delayed && answer && <p className="rounded-[18px] bg-[#eff1ea] px-4 py-2">{parts(answer)}</p>}
      {!delayed && answer && answer.suggestions.length > 0 && <div className="mt-3">{rows(answer.suggestions.filter((s) => !PROMPTS.includes(s)))}</div>}
    </div>
    {session ? <form className="mt-1 flex gap-2" onSubmit={(e) => { e.preventDefault(); void ask(question); }}>
      <input aria-label="Your question" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={300} className="k-field flex-1" placeholder="Ask about this match" />
      {Speech && <button type="button" onClick={listen} disabled={wait > 0 || thinking || delayed} aria-pressed={listening} aria-label={listening ? "Stop listening" : "Ask by voice"} className={`k-btn k-icon ${listening ? "k-primary" : "k-soft"}`}><Icon name="mic" size={21} /></button>}
      <button type="submit" className="k-btn k-primary k-icon" aria-label="Ask the match" disabled={wait > 0 || thinking || delayed || !question.trim()}><Icon name="send" size={20} /></button>
    </form> : <button type="button" className="k-btn k-primary w-full" onClick={signIn}>Sign in to ask</button>}
  </section>;
}
