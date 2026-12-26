import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { asc, eq, sql as dsql } from "drizzle-orm";
import { GROQ_WRITER, configuredProviders } from "@krikbuzz/ai";
import { DEFAULT_TEAMS, type EngineBall, scorecard } from "@krikbuzz/engine";
import { LinePicker, buildLibrary, fill, situationOf, slotValues } from "@krikbuzz/commentary";
import { connect, lineLibrary, pgQuota, plannedBalls, plannedMatches, radioClips } from "@krikbuzz/db";
import { DATABASE_URL } from "../config.js";
import { makeAsk } from "./ai.js";
import { KEYS_PER_CALL, LINES_PER_KEY, growLibrary, planKeys, wellPlaced } from "./library.js";
import { writeLinesFor } from "./lines.js";
import { createPlannedMatches } from "./planned.js";
import { ffmpegAvailable } from "./radio/audio.js";
import { remainingCredits } from "./radio/gradium.js";
import { CREDIT_FLOOR, estimateCredits, openJobs, refusedForDate, runRadio } from "./radio/radio.js";

// committed, so the lines reach the live site with a push
const AI_LIBRARY_FILE = fileURLToPath(new URL("../../../../packages/commentary/src/ai-library.json", import.meta.url));

async function saveLibrary(): Promise<void> {
  const out: Record<string, string[]> = {};
  for (const r of await db.select().from(lineLibrary).orderBy(asc(lineLibrary.id))) {
    if (wellPlaced(r.template)) (out[r.situation] ??= []).push(r.template);
  }
  writeFileSync(AI_LIBRARY_FILE, JSON.stringify(out, null, 1) + "\n");
  log(`Saved ${Object.values(out).flat().length} lines to packages/commentary/src/ai-library.json.`);
}

const USAGE = `Usage: pnpm factory <command>
  matches --count N          play N matches in private and store them (no AI)
  library [--yes] [--max-calls N]   ask the AI for ${LINES_PER_KEY} lines per situation (prints an estimate; needs --yes)
  lines [--yes] [--max-calls N]     ask the AI for a line per planned ball, 4 overs per call (prints an estimate; needs --yes)
  export-library             write the saved AI lines to the committed file (no AI)
  report [--match ID]        print one planned match with its commentary, for reading
  radio [--match ID | --matches N] [--floor N] [--limit-overs N] [--kind wicket|big|quiet|normal] [--podcast] [--yes] [--allow-paid]
                             --matches N does the first N planned matches (over clips, then both shows); --floor N stops at N credits left (default 10000)
                             --podcast makes the 90-second show for each innings instead of over clips
                             make two-voice radio clips (prints the credits first; needs --yes)
  radio-report               write docs/VOICE-CHECK.md from the clips made so far`;

const args = process.argv.slice(2);
const cmd = args[0];
const flag = (name: string) => args.includes(`--${name}`);
const value = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const log = (m: string) => console.log(m);

const { sql, db } = connect(DATABASE_URL, 4);
const providers = configuredProviders(process.env);
const quota = pgQuota(sql);

function providerSummary(): string {
  if (!providers.length) return "No AI key is set (GROQ_API_KEY or GEMINI_API_KEY), so there is nothing to call.";
  const perDay = providers.reduce((n, p) => n + p.dailyLimit, 0);
  return `Providers: ${providers.map((p) => `${p.name} (${p.dailyLimit} calls a day)`).join(", ")}. About ${perDay} calls a day in total.`;
}

async function main() {
  if (cmd === "matches") {
    const count = Number(value("count") ?? 30);
    if (!Number.isInteger(count) || count < 1 || count > 200) throw new Error("--count must be 1 to 200");
    const ids = await createPlannedMatches(db, count);
    log(`Stored ${ids.length} planned matches. Their seeds are not printed.`);
  } else if (cmd === "library") {
    const keys = planKeys();
    const have = new Map<string, number>();
    for (const r of await db.select().from(lineLibrary)) have.set(r.situation, (have.get(r.situation) ?? 0) + 1);
    const needed = keys.filter((k) => (have.get(k) ?? 0) < 3).length;
    log(`${keys.length} situations planned, ${needed} still need lines: about ${Math.ceil(needed / KEYS_PER_CALL)} AI calls.`);
    log(providerSummary());
    if (!flag("yes")) return log("Estimate only. Run again with --yes to start. It saves after every call and can be run again tomorrow.");
    if (!providers.length) return;
    const writers = configuredProviders(process.env, fetch, GROQ_WRITER);
    const stats = await growLibrary({ db, ask: makeAsk(writers, quota, "line_library"), keys, maxCalls: Number(value("max-calls")) || undefined, log });
    log(`Done: ${stats.calls} calls, ${stats.added} lines kept, ${stats.rejected} rejected${stats.stoppedEarly ? ". Stopped early (daily limit or no answer); run again later." : "."}`);
    await saveLibrary();
  } else if (cmd === "export-library") {
    await saveLibrary();
  } else if (cmd === "lines") {
    const matches = await db.select({ id: plannedMatches.id }).from(plannedMatches).orderBy(asc(plannedMatches.id));
    const open = await db.select({ id: plannedBalls.matchId, left: dsql<number>`count(*)::int` }).from(plannedBalls)
      .where(dsql`${plannedBalls.line} is null`).groupBy(plannedBalls.matchId);
    const groups = open.reduce((n, r) => n + Math.ceil(r.left / 24), 0);
    log(`${matches.length} planned matches, ${open.length} still have balls without lines: about ${groups} AI calls (more when a retry is needed).`);
    log(providerSummary());
    if (!flag("yes")) return log("Estimate only. Run again with --yes to start. It saves after every call and can be run again tomorrow.");
    if (!providers.length) return;
    const ask = makeAsk(providers, quota, "planned_lines");
    let left = Number(value("max-calls")) || undefined;
    for (const m of open) {
      const stats = await writeLinesFor({ db, ask, matchId: m.id, maxCalls: left, log });
      if (left !== undefined) left -= stats.calls;
      log(`${m.id}: ${stats.calls} calls, ${stats.written} lines written, ${stats.fellBack} fall back to the library.`);
      if (stats.stoppedEarly || (left !== undefined && left <= 0)) return log("Stopped early (daily limit or no answer); run again later.");
    }
  } else if (cmd === "radio") {
    const key = process.env.GRADIUM_API_KEY;
    if (!key) return log("No GRADIUM_API_KEY in .env. Nothing was sent anywhere.");
    if (refusedForDate(Date.now(), flag("allow-paid"))) return log("Full-duplex voices are free only until 31 Dec 2026. Add --allow-paid to go on.");
    if (!(await ffmpegAvailable())) return log("ffmpeg with the libopus encoder was not found. Install ffmpeg or set FFMPEG_PATH.");
    const floor = Number(value("floor") ?? CREDIT_FLOOR);
    if (!Number.isInteger(floor) || floor < CREDIT_FLOOR) throw new Error(`--floor must be a whole number of at least ${CREDIT_FLOOR}`);
    const kind = value("kind");
    const podcast = flag("podcast");
    const all = await db.select({ id: plannedMatches.id }).from(plannedMatches).orderBy(asc(plannedMatches.id));
    const withClips = new Set((await db.select({ id: radioClips.matchId }).from(radioClips)).map((r) => r.id));
    const batch = Number(value("matches")) || 0;
    const ids = batch
      ? [...all.filter((m) => withClips.has(m.id)), ...all.filter((m) => !withClips.has(m.id))].slice(0, batch).map((m) => m.id)
      : [value("match") ?? all[0]?.id].filter((m): m is string => !!m);
    if (!ids.length) return log("No planned matches yet. Run: pnpm factory matches --count 30");
    // With --matches, each match gets its over clips and then both innings shows.
    const parts = batch ? [false, true] : [podcast];
    const bal = await remainingCredits(key);
    let planned = 0;
    const jobs: Array<{ id: string; podcast: boolean; limit: number }> = [];
    for (const id of ids) for (const p of parts) {
      const open = await openJobs(db, id, { podcast: p, kind });
      const limit = Math.min(Number(value("limit-overs")) || open.length, open.length);
      log(`Match ${id}: ${open.length} ${p ? "innings shows" : "overs"} still without a clip, making ${limit}.`);
      planned += p ? limit * 9 : limit;
      if (limit) jobs.push({ id, podcast: p, limit });
    }
    log(`Expected speech-to-text credits: about ${estimateCredits(planned)} (voices are free until 31 Dec 2026). Balance: ${bal.remaining} of ${bal.allocated}; the run stops at ${floor}.`);
    if (!flag("yes")) return log("Estimate only. Run again with --yes to start. It saves after every clip and can be run again.");
    let made = 0, dropped = 0, credits = 0;
    for (const j of jobs) {
      const r = await runRadio({ db, key, matchId: j.id, limit: j.limit, kind, podcast: j.podcast, floor, log });
      made += r.made; dropped += r.dropped; credits += r.credits;
      if (r.stoppedEarly) break;
    }
    const after = await remainingCredits(key).catch(() => null);
    if (!after) return log(`Done: ${made} clips, ${dropped} overs left as text only. The balance could not be read (no connection); it was ${bal.remaining} at the start.`);
    log(`Done: ${made} clips, ${dropped} overs left as text only, about ${credits} credits counted. Balance now ${after.remaining} (was ${bal.remaining}, used ${bal.remaining - after.remaining}).`);
  } else if (cmd === "radio-report") {
    const rows = await db.select().from(radioClips);
    type A = { ok: boolean; reasons: string[]; suggestions?: string[]; template: string; attempt: number; heard: string };
    const att = (r: (typeof rows)[number]) => ((r.checkResult as { attempts: A[] }).attempts ?? []);
    const made = rows.filter((r) => r.file);
    const firstTime = made.filter((r) => att(r)[0]?.ok).length;
    const wrongFirst = rows.filter((r) => att(r)[0] && !att(r)[0]!.ok);
    const dropped = rows.filter((r) => !r.file);
    const credits = rows.reduce((n, r) => n + ((r.checkResult as { credits?: number }).credits ?? 0), 0);
    const md = [
      "# Radio clips: what the listening check found",
      "",
      "Generated by `pnpm factory radio-report`. Each clip is spoken by two Gradium voices, then listened to by Gradium speech-to-text. Every number in the script must be heard, in order, and no other number may be heard. Names must be heard exactly, or in the owner-approved spelling list (apps/worker/src/factory/radio/name-map.json).",
      "",
      "| | |",
      "|---|---|",
      `| Clips made | ${made.length} |`,
      `| Right the first time | ${firstTime} |`,
      `| Wrong at least once | ${wrongFirst.length} |`,
      `| Dropped (text only) | ${dropped.length} |`,
      `| Speech-to-text credits counted | ${credits} (voices are free until 31 Dec 2026) |`,
      "",
      "## Wrong the first time",
      "",
      wrongFirst.length ? wrongFirst.map((r) => `- innings ${r.innings} over ${r.over}: ${att(r)[0]!.reasons.join("; ")} (heard: ${att(r)[0]!.heard})${r.file ? " then fixed on attempt " + (att(r).findIndex((a) => a.ok) + 1) : " then dropped"}`).join("\n") : "None so far.",
      "",
      "## Dropped",
      "",
      dropped.length ? dropped.map((r) => `- innings ${r.innings} over ${r.over}: ${att(r).map((a) => a.reasons.join("; ")).join(" | ")}`).join("\n") : "None so far.",
      "",
      "## Does the check really reject wrong audio?",
      "",
      "`pnpm test:radio` makes audio from five scripts with a deliberately changed number (score runs, wickets, overs, runs in the over, score turned round) and checks each against the true script. Last run 23 Dec 2026: all 5 rejected, each with a numbers reason.",
      "",
    ].join("\n");
    writeFileSync(new URL("../../../../docs/VOICE-CHECK.md", import.meta.url), md);
    log(`Wrote docs/VOICE-CHECK.md: ${made.length} clips, ${firstTime} right first time, ${dropped.length} dropped.`);
  } else if (cmd === "report") {
    const id = value("match") ?? (await db.select({ id: plannedMatches.id }).from(plannedMatches).orderBy(asc(plannedMatches.id)).limit(1))[0]?.id;
    if (!id) return log("No planned matches yet. Run: pnpm factory matches --count 30");
    const rows = await db.select().from(plannedBalls).where(eq(plannedBalls.matchId, id)).orderBy(asc(plannedBalls.n));
    const balls = rows.map((r) => r.payload as EngineBall);
    const picker = new LinePicker(buildLibrary(DEFAULT_TEAMS));
    log(`Planned match ${id}, ${balls.length} balls (library lines are picked fresh each time a match is played)\n`);
    let lastInnings = 0;
    balls.forEach((b, i) => {
      if (b.innings !== lastInnings) { lastInnings = b.innings; log(`\n=== Innings ${b.innings}:===`); }
      const template = rows[i]!.line;
      const filled = template ? fill(template, slotValues(b, situationOf(b, balls.slice(0, i)))) : null;
      const text = filled ?? picker.pick(b, balls.slice(0, i)).text;
      log(`${b.overLabel.padEnd(5)} ${b.score.runs}/${b.score.wickets}  ${filled ? "[ai]" : "[lib]"} ${text}`);
    });
    const card = scorecard(balls);
    for (const inn of card.innings) log(`\nInnings ${inn.innings}: ${inn.total}/${inn.wickets} in ${inn.overs} overs`);
  } else {
    log(USAGE);
  }
}

try { await main(); } finally { await sql.end(); }
