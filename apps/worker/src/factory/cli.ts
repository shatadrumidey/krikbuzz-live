import { asc, eq, sql as dsql } from "drizzle-orm";
import { configuredProviders } from "@krikbuzz/ai";
import { DEFAULT_TEAMS, type EngineBall, scorecard } from "@krikbuzz/engine";
import { LinePicker, buildLibrary, fill, situationOf, slotValues } from "@krikbuzz/commentary";
import { connect, lineLibrary, pgQuota, plannedBalls, plannedMatches } from "@krikbuzz/db";
import { DATABASE_URL } from "../config.js";
import { makeAsk } from "./ai.js";
import { LINES_PER_KEY, growLibrary, planKeys } from "./library.js";
import { writeLinesFor } from "./lines.js";
import { createPlannedMatches } from "./planned.js";

const USAGE = `Usage: pnpm factory <command>
  matches --count N          play N matches in private and store them (no AI)
  library [--yes] [--max-calls N]   ask the AI for ${LINES_PER_KEY} lines per situation (prints an estimate; needs --yes)
  lines [--yes] [--max-calls N]     ask the AI for a line per planned ball, 4 overs per call (prints an estimate; needs --yes)
  report [--match ID]        print one planned match with its commentary, for reading`;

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
    const needed = keys.filter((k) => (have.get(k) ?? 0) < LINES_PER_KEY).length;
    log(`${keys.length} situations planned, ${needed} still need lines: about ${needed} AI calls.`);
    log(providerSummary());
    if (!flag("yes")) return log("Estimate only. Run again with --yes to start. It saves after every call and can be run again tomorrow.");
    if (!providers.length) return;
    const stats = await growLibrary({ db, ask: makeAsk(providers, quota, "line_library"), keys, maxCalls: Number(value("max-calls")) || undefined, log });
    log(`Done: ${stats.calls} calls, ${stats.added} lines kept, ${stats.rejected} rejected${stats.stoppedEarly ? ". Stopped early (daily limit or no answer); run again later." : "."}`);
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
