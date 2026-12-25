import { and, asc, eq } from "drizzle-orm";
import { type EngineBall } from "@krikbuzz/engine";
import { type Db, plannedBalls, radioClips } from "@krikbuzz/db";
import { toOpus } from "./audio.js";
import { LimitError, SHOW_TTS_TIMEOUT_MS, STT_CREDITS_PER_SECOND, pcmSeconds, remainingCredits, synthesize, transcribe } from "./gradium.js";
import { showFor } from "./podcast.js";
import { type OverFacts, type Script, overFacts, scriptFor } from "./script.js";
import { verifyTranscript } from "./verify.js";

export const CREDIT_FLOOR = 10_000;
export const FREE_UNTIL = Date.parse("2027-01-01T00:00:00Z");
export const MAX_ATTEMPTS = 3;
const CLIP_SECONDS: [number, number] = [5, 18];
const SHOW_SECONDS: [number, number] = [60, 125];
export const SHOW_OVER = 0;
const POLITE_WAIT_MS = 1500;
const LIMIT_WAIT_MS = 30_000;
const LIMIT_RETRIES = 3;
const CLIP_SECONDS_GUESS = 11;
const RETRY_ALLOWANCE = 1.3;
const CONNECTION_TRIES = 3;
const CONNECTION_WAIT_MS = 15_000;
const MAX_SKIPPED = 3;

export type Attempt = { attempt: number; template: string; ok: boolean; reasons: string[]; seconds: number; credits: number; heard: string; suggestions: string[] };
export type ClipKey = { innings: number; over: number };
export type ClipResult = { key: ClipKey; file: string | null; seconds: number; attempts: Attempt[]; credits: number; spoken: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const estimateCredits = (overs: number) => Math.ceil(overs * CLIP_SECONDS_GUESS * STT_CREDITS_PER_SECOND * RETRY_ALLOWANCE);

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

/** Make one clip: the same script twice, then a new script, then give up and leave it as text only. */
export async function makeClip(
  key: string, id: ClipKey, scriptFor: (attempt: number) => Script | null, seconds: [number, number], log: (m: string) => void,
): Promise<ClipResult> {
  const attempts: Attempt[] = [];
  let credits = 0;
  let spoken = "";
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const script = scriptFor(attempt);
    if (!script) break;
    spoken = script.spoken;
    const pcm = await withLimitWaits(() => synthesize(key, script.lines, seconds[1] > CLIP_SECONDS[1] ? SHOW_TTS_TIMEOUT_MS : undefined), log);
    const length = pcmSeconds(pcm);
    const spent = Math.ceil(length) * STT_CREDITS_PER_SECOND;
    credits += spent;
    const heard = await withLimitWaits(() => transcribe(key, pcm), log);
    const verdict = verifyTranscript(script.spoken, heard);
    const reasons = [...verdict.reasons];
    if (length < seconds[0] || length > seconds[1]) reasons.push(`length: ${length.toFixed(1)} s`);
    const ok = reasons.length === 0;
    attempts.push({ attempt, template: script.template, ok, reasons, seconds: length, credits: spent, heard, suggestions: verdict.suggestions });
    log(`  attempt ${attempt} (${script.template}, ${length.toFixed(0)} s): ${ok ? "heard correctly" : reasons.join("; ")}`);
    if (!ok) log(`    heard: ${heard.slice(0, 700)}`);
    if (ok) return { key: id, file: await toOpus(pcm), seconds: length, attempts, credits, spoken };
  }
  return { key: id, file: null, seconds: 0, attempts, credits, spoken: "" };
}

export async function saveResult(db: Db, matchId: string, r: ClipResult): Promise<void> {
  const row = {
    matchId, innings: r.key.innings, over: r.key.over, file: r.file ?? "", durationMs: Math.round(r.seconds * 1000),
    transcript: r.file ? r.spoken : "", checkResult: { ok: r.file !== null, attempts: r.attempts, credits: r.credits },
  };
  await db.insert(radioClips).values(row).onConflictDoUpdate({ target: [radioClips.matchId, radioClips.innings, radioClips.over], set: row });
}

export async function alreadyDone(db: Db, matchId: string): Promise<Set<string>> {
  const rows = await db.select({ i: radioClips.innings, o: radioClips.over }).from(radioClips).where(and(eq(radioClips.matchId, matchId)));
  return new Set(rows.map((r) => `${r.i}:${r.o}`));
}

export async function loadBalls(db: Db, matchId: string): Promise<EngineBall[]> {
  const rows = await db.select().from(plannedBalls).where(eq(plannedBalls.matchId, matchId)).orderBy(asc(plannedBalls.n));
  return rows.map((r) => r.payload as EngineBall);
}

type Job = { id: ClipKey; label: string; script: (attempt: number) => Script | null; seconds: [number, number] };

/** What is still to make: the innings shows, or the over clips. */
export async function openJobs(db: Db, matchId: string, opts: { podcast?: boolean; kind?: string }): Promise<Job[]> {
  const done = await alreadyDone(db, matchId);
  const balls = await loadBalls(db, matchId);
  if (opts.podcast) {
    return ([1, 2] as const).filter((n) => !done.has(`${n}:${SHOW_OVER}`) && balls.some((b) => b.innings === n)).map((n) => ({
      id: { innings: n, over: SHOW_OVER }, label: `Innings ${n} show`, seconds: SHOW_SECONDS,
      script: (attempt) => showFor(balls.filter((b) => b.innings === n), matchId, 0, attempt),
    }));
  }
  return overFacts(balls).filter((o) => !done.has(`${o.innings}:${o.over}`) && (!opts.kind || o.kind === opts.kind)).map((f) => ({
    id: { innings: f.innings, over: f.over }, label: `Innings ${f.innings} over ${f.over} (${f.kind})`, seconds: CLIP_SECONDS,
    script: (attempt) => scriptFor(f, attempt),
  }));
}

/** The balance call is a plain fetch, so a dropped connection needs the same patience as a clip. Null means it could not be read. */
async function balanceWithRetries(key: string, log: (m: string) => void): Promise<Awaited<ReturnType<typeof remainingCredits>> | null> {
  for (let tryNo = 1; tryNo <= CONNECTION_TRIES; tryNo++) {
    try { return await remainingCredits(key); } catch (e) {
      log(`  connection problem reading the credit balance (${tryNo} of ${CONNECTION_TRIES}): ${(e as Error).message}`);
      if (tryNo < CONNECTION_TRIES) await sleep(CONNECTION_WAIT_MS);
    }
  }
  log("Stopping: the credit balance could not be read, so nothing more is made until the connection is back.");
  return null;
}

export async function runRadio(opts: {
  db: Db; key: string; matchId: string; limit: number; kind?: string; podcast?: boolean; floor?: number; log: (m: string) => void;
}): Promise<{ made: number; dropped: number; credits: number; stoppedEarly: boolean }> {
  const { db, key, matchId, limit, log } = opts;
  const floor = opts.floor ?? CREDIT_FLOOR;
  const todo = (await openJobs(db, matchId, opts)).slice(0, limit);
  let made = 0, dropped = 0, credits = 0, skipped = 0;
  for (const job of todo) {
    const bal = await balanceWithRetries(key, log);
    if (!bal) return { made, dropped, credits, stoppedEarly: true };
    if (bal.remaining - estimateCredits(opts.podcast ? 9 : 1) < floor) {
      log(`Stopping: ${bal.remaining} credits left, and the floor is ${floor}.`);
      return { made, dropped, credits, stoppedEarly: true };
    }
    log(job.label);
    let r: ClipResult | null = null;
    for (let tryNo = 1; tryNo <= CONNECTION_TRIES && !r; tryNo++) {
      try { r = await makeClip(key, job.id, job.script, job.seconds, log); } catch (e) {
        log(`  connection problem (${tryNo} of ${CONNECTION_TRIES}): ${(e as Error).message}`);
        if (tryNo < CONNECTION_TRIES) await sleep(CONNECTION_WAIT_MS);
      }
    }
    if (!r) {
      log("  left for the next run");
      skipped++;
      if (skipped >= MAX_SKIPPED) return { made, dropped, credits, stoppedEarly: true };
      continue;
    }
    await saveResult(db, matchId, r);
    credits += r.credits;
    if (r.file) made++; else dropped++;
    await sleep(POLITE_WAIT_MS);
  }
  return { made, dropped, credits, stoppedEarly: false };
}
