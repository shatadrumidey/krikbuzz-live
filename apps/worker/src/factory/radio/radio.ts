import { and, asc, eq } from "drizzle-orm";
import { type EngineBall } from "@krikbuzz/engine";
import { type Db, plannedBalls, radioClips } from "@krikbuzz/db";
import { toOpus } from "./audio.js";
import { LimitError, STT_CREDITS_PER_SECOND, pcmSeconds, remainingCredits, synthesize, transcribe } from "./gradium.js";
import { type OverFacts, overFacts, scriptFor } from "./script.js";
import { verifyTranscript } from "./verify.js";

export const CREDIT_FLOOR = 10_000;
export const FREE_UNTIL = Date.parse("2027-01-01T00:00:00Z");
export const MAX_ATTEMPTS = 3;
const MIN_SECONDS = 5;
const MAX_SECONDS = 18;
const POLITE_WAIT_MS = 1500;
const LIMIT_WAIT_MS = 30_000;
const LIMIT_RETRIES = 3;
const CLIP_SECONDS_GUESS = 11;
const RETRY_ALLOWANCE = 1.3;

export type Attempt = { attempt: number; template: string; ok: boolean; reasons: string[]; seconds: number; credits: number; heard: string; suggestions: string[] };
export type ClipResult = { facts: OverFacts; file: string | null; seconds: number; attempts: Attempt[]; credits: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const estimateCredits = (overs: number) => Math.ceil(overs * CLIP_SECONDS_GUESS * STT_CREDITS_PER_SECOND * RETRY_ALLOWANCE);

export async function loadOvers(db: Db, matchId: string): Promise<OverFacts[]> {
  const rows = await db.select().from(plannedBalls).where(eq(plannedBalls.matchId, matchId)).orderBy(asc(plannedBalls.n));
  return overFacts(rows.map((r) => r.payload as EngineBall));
}

export const refusedForDate = (now: number, allowPaid: boolean) => now >= FREE_UNTIL && !allowPaid;

async function withLimitWaits<T>(fn: () => Promise<T>, log: (m: string) => void): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (!(e instanceof LimitError) || i >= LIMIT_RETRIES) throw e;
      log(`  limit reached (${e.message}); waiting ${LIMIT_WAIT_MS / 1000} s`);
      await sleep(LIMIT_WAIT_MS);
    }
  }
}

/** Make one over's clip: the same script twice, then a new script, then give up and leave the over as text only. */
export async function makeClip(key: string, f: OverFacts, log: (m: string) => void): Promise<ClipResult> {
  const attempts: Attempt[] = [];
  let credits = 0;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const script = scriptFor(f, attempt);
    if (!script) break;
    const pcm = await withLimitWaits(() => synthesize(key, script.lines), log);
    const seconds = pcmSeconds(pcm);
    const spent = Math.ceil(seconds) * STT_CREDITS_PER_SECOND;
    credits += spent;
    const heard = await withLimitWaits(() => transcribe(key, pcm), log);
    const verdict = verifyTranscript(script.spoken, heard);
    const reasons = [...verdict.reasons];
    if (seconds < MIN_SECONDS || seconds > MAX_SECONDS) reasons.push(`length: ${seconds.toFixed(1)} s`);
    const ok = reasons.length === 0;
    attempts.push({ attempt, template: script.template, ok, reasons, seconds, credits: spent, heard, suggestions: verdict.suggestions });
    log(`  attempt ${attempt} (${script.template}): ${ok ? "heard correctly" : reasons.join("; ")}`);
    if (ok) return { facts: f, file: await toOpus(pcm), seconds, attempts, credits };
  }
  return { facts: f, file: null, seconds: 0, attempts, credits };
}

export async function saveResult(db: Db, matchId: string, r: ClipResult): Promise<void> {
  const last = r.attempts[r.attempts.length - 1];
  const script = last ? scriptFor(r.facts, last.attempt)?.spoken ?? "" : "";
  const row = {
    matchId, innings: r.facts.innings, over: r.facts.over, file: r.file ?? "", durationMs: Math.round(r.seconds * 1000),
    transcript: r.file ? script : "", checkResult: { ok: r.file !== null, attempts: r.attempts, credits: r.credits },
  };
  await db.insert(radioClips).values(row).onConflictDoUpdate({ target: [radioClips.matchId, radioClips.innings, radioClips.over], set: row });
}

export async function alreadyDone(db: Db, matchId: string): Promise<Set<string>> {
  const rows = await db.select({ i: radioClips.innings, o: radioClips.over }).from(radioClips).where(and(eq(radioClips.matchId, matchId)));
  return new Set(rows.map((r) => `${r.i}:${r.o}`));
}

export async function runRadio(opts: {
  db: Db; key: string; matchId: string; limit: number; kind?: string; log: (m: string) => void;
}): Promise<{ made: number; dropped: number; credits: number; stoppedEarly: boolean }> {
  const { db, key, matchId, limit, kind, log } = opts;
  const done = await alreadyDone(db, matchId);
  const todo = (await loadOvers(db, matchId)).filter((o) => !done.has(`${o.innings}:${o.over}`) && (!kind || o.kind === kind)).slice(0, limit);
  let made = 0, dropped = 0, credits = 0;
  for (const f of todo) {
    const bal = await remainingCredits(key);
    if (bal.remaining - estimateCredits(1) < CREDIT_FLOOR) {
      log(`Stopping: ${bal.remaining} credits left, and the floor is ${CREDIT_FLOOR}.`);
      return { made, dropped, credits, stoppedEarly: true };
    }
    log(`Innings ${f.innings} over ${f.over} (${f.kind})`);
    let r: ClipResult;
    try { r = await makeClip(key, f, log); } catch (e) {
      log(`  stopped: ${(e as Error).message}`);
      return { made, dropped, credits, stoppedEarly: true };
    }
    await saveResult(db, matchId, r);
    credits += r.credits;
    if (r.file) made++; else dropped++;
    await sleep(POLITE_WAIT_MS);
  }
  return { made, dropped, credits, stoppedEarly: false };
}
