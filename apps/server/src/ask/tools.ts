import type { Ball } from "@krikbuzz/shared";
import type { Ctx, FactDraft, Phase, ToolCall, ToolResult } from "./types.js";

const MAX_BALLS = 120;
const PHASE_OVERS: Record<Phase, [number, number]> = { powerplay: [1, 6], middle: [7, 15], death: [16, 20] };
const PHASE_LABEL: Record<Phase, string> = { powerplay: "the powerplay", middle: "the middle overs", death: "the death overs" };

const faced = (b: Ball) => b.extraType !== "wide";
const total = (b: Ball) => b.runsBat + b.extras;
const charged = (b: Ball) => b.runsBat + (b.extraType === "wide" || b.extraType === "noball" ? b.extras : 0);
const credited = (b: Ball) => b.wicket !== null && b.wicket.kind !== "runout";
const seqs = (bs: Ball[]) => bs.map((b) => b.seq);
const sum = (bs: Ball[], f: (b: Ball) => number) => bs.reduce((n, b) => n + f(b), 0);
const legalCount = (bs: Ball[]) => bs.filter((b) => b.legal).length;
const fmtOvers = (legal: number) => `${Math.floor(legal / 6)}.${legal % 6}`;
const round2 = (n: number) => Math.round(n * 100) / 100;

const fact = (slot: string, kind: FactDraft["kind"], value: string | number, ids: number[], calc: FactDraft["calc"]): FactDraft =>
  ({ slot, kind, value, seqs: ids, calc });
const nameFact = (slot: string, name: string, ids: number[] = []) => fact(slot, "player", name, ids, "none");

export const currentInnings = (ctx: Ctx): Ball[] => {
  const last = ctx.balls[ctx.balls.length - 1];
  return last ? ctx.balls.filter((b) => b.innings === last.innings) : [];
};

const teamOf = (ctx: Ctx, striker: string) =>
  ctx.teams.find((t) => t.players.includes(striker))?.name ?? "The batting side";

function byName(balls: Ball[], key: "striker" | "bowler") {
  const map = new Map<string, Ball[]>();
  for (const b of balls) {
    const list = map.get(b[key]);
    if (list) list.push(b); else map.set(b[key], [b]);
  }
  return map;
}

export function score(ctx: Ctx): ToolResult {
  const inn = currentInnings(ctx);
  const last = inn[inn.length - 1];
  if (!last) return { variant: "not_started", facts: [] };
  const legal = legalCount(inn);
  return {
    variant: "default",
    facts: [
      fact("team", "team", teamOf(ctx, last.striker), [], "none"),
      fact("runs", "runs", sum(inn, total), seqs(inn), "sum_total"),
      fact("wickets", "wickets", inn.filter((b) => b.wicket).length, seqs(inn.filter((b) => b.wicket)), "count"),
      fact("overs", "overs", fmtOvers(legal), seqs(inn.filter((b) => b.legal)), "overs"),
      fact("rate", "rate", legal === 0 ? 0 : round2((sum(inn, total) * 6) / legal), seqs(inn), "run_rate"),
    ],
  };
}

function battingLine(name: string, balls: Ball[]) {
  const mine = balls.filter((b) => b.striker === name && faced(b));
  return { mine, runs: sum(mine, (b) => b.runsBat) };
}

const squadOf = (ctx: Ctx, team?: string): ReadonlySet<string> | null =>
  team ? new Set(ctx.teams.find((t) => t.name === team)?.players ?? []) : null;

export function topScorer(ctx: Ctx, team?: string): ToolResult {
  const squad = squadOf(ctx, team);
  const rows = [...byName(ctx.balls.filter(faced), "striker")].filter(([name]) => !squad || squad.has(name)).map(([name]) => ({ name, ...battingLine(name, ctx.balls) }));
  const best = Math.max(0, ...rows.map((r) => r.runs));
  if (best === 0) return { variant: "none", facts: [] };
  const top = rows.filter((r) => r.runs === best).sort((a, b) => a.name.localeCompare(b.name));
  const a = top[0]!;
  const runsFact = (slot: string, r: typeof a) => fact(slot, "runs", r.runs, seqs(r.mine), "sum_bat");
  if (top.length > 1) {
    return { variant: "tie", facts: [nameFact("player", a.name, seqs(a.mine)), nameFact("player2", top[1]!.name, seqs(top[1]!.mine)), runsFact("runs", a)] };
  }
  return {
    variant: "default",
    facts: [nameFact("player", a.name, seqs(a.mine)), runsFact("runs", a), fact("balls", "balls", a.mine.length, seqs(a.mine), "count_faced")],
  };
}

export function topWicketTaker(ctx: Ctx, team?: string): ToolResult {
  const squad = squadOf(ctx, team);
  const rows = [...byName(ctx.balls, "bowler")].filter(([name]) => !squad || squad.has(name)).map(([name, bs]) => ({ name, bs, wk: bs.filter(credited) }));
  const best = Math.max(0, ...rows.map((r) => r.wk.length));
  if (best === 0) return { variant: "none", facts: [] };
  const top = rows.filter((r) => r.wk.length === best).sort((a, b) => a.name.localeCompare(b.name));
  const a = top[0]!;
  const wk = (slot: string, r: typeof a) => fact(slot, "wickets", r.wk.length, seqs(r.wk), "count");
  if (top.length > 1) {
    return { variant: "tie", facts: [nameFact("player", a.name, seqs(a.wk)), nameFact("player2", top[1]!.name, seqs(top[1]!.wk)), wk("wickets", a)] };
  }
  return {
    variant: "default",
    facts: [
      nameFact("player", a.name, seqs(a.wk)), wk("wickets", a),
      fact("runs", "runs", sum(a.bs, charged), seqs(a.bs), "sum_charged"),
      fact("overs", "overs", fmtOvers(legalCount(a.bs)), seqs(a.bs.filter((b) => b.legal)), "overs"),
    ],
  };
}

export function batter(ctx: Ctx, name: string): ToolResult {
  const { mine, runs } = battingLine(name, ctx.balls);
  const appeared = ctx.balls.some((b) => b.striker === name || b.nonStriker === name);
  if (!appeared) return { variant: "not_batted", facts: [nameFact("player", name)] };
  const out = ctx.balls.find((b) => b.wicket?.out === name);
  const fours = mine.filter((b) => b.runsBat === 4);
  const sixes = mine.filter((b) => b.runsBat === 6);
  return {
    variant: out ? "out" : "default",
    facts: [
      nameFact("player", name, seqs(mine)),
      fact("runs", "runs", runs, seqs(mine), "sum_bat"),
      fact("balls", "balls", mine.length, seqs(mine), "count_faced"),
      fact("fours", "fours", fours.length, seqs(fours), "count"),
      fact("sixes", "sixes", sixes.length, seqs(sixes), "count"),
    ],
  };
}

export function bowler(ctx: Ctx, name: string): ToolResult {
  const bs = ctx.balls.filter((b) => b.bowler === name);
  const legal = legalCount(bs);
  if (legal === 0) return { variant: "not_bowled", facts: [nameFact("player", name)] };
  const wk = bs.filter(credited);
  return {
    variant: "default",
    facts: [
      nameFact("player", name, seqs(bs)),
      fact("overs", "overs", fmtOvers(legal), seqs(bs.filter((b) => b.legal)), "overs"),
      fact("runs", "runs", sum(bs, charged), seqs(bs), "sum_charged"),
      fact("wickets", "wickets", wk.length, seqs(wk), "count"),
      fact("economy", "economy", round2((sum(bs, charged) * 6) / legal), seqs(bs), "economy"),
    ],
  };
}

/** The named team's innings, or the one being played. */
function inningsOf(ctx: Ctx, team?: string): Ball[] {
  const squad = squadOf(ctx, team);
  return squad ? ctx.balls.filter((b) => squad.has(b.striker)) : currentInnings(ctx);
}

/** "This over" is the one being bowled; "last over" is the last one finished. */
function overNumber(inn: Ball[], over?: number, current?: boolean): number | undefined {
  if (over !== undefined) return over;
  const newest = inn[inn.length - 1]?.over;
  if (current) return newest;
  const done = inn.filter((b) => b.overEnd);
  return done[done.length - 1]?.over ?? newest;
}

export function overSummary(ctx: Ctx, over?: number, current?: boolean, team?: string): ToolResult {
  const inn = inningsOf(ctx, team);
  const n = overNumber(inn, over, current);
  const bs = n === undefined ? [] : inn.filter((b) => b.over === n);
  if (!bs.length || n === undefined) return { variant: "not_bowled", facts: [] };
  const wk = bs.filter((b) => b.wicket);
  return {
    variant: bs.some((b) => b.overEnd) ? "default" : "in_progress",
    facts: [
      fact("over", "over", n, seqs(bs), "none"), nameFact("player", bs[0]!.bowler, seqs(bs)),
      fact("runs", "runs", sum(bs, total), seqs(bs), "sum_total"), fact("wickets", "wickets", wk.length, seqs(wk), "count"),
    ],
  };
}

export function partnership(ctx: Ctx): ToolResult {
  const inn = currentInnings(ctx);
  const last = inn[inn.length - 1];
  if (!last) return { variant: "not_started", facts: [] };
  if (last.wicket) return { variant: "new_pair", facts: [] };
  let from = 0;
  for (let i = inn.length - 1; i >= 0; i--) if (inn[i]!.wicket) { from = i + 1; break; }
  const bs = inn.slice(from);
  return {
    variant: "default",
    facts: [
      nameFact("player", last.striker), nameFact("player2", last.nonStriker),
      fact("runs", "runs", sum(bs, total), seqs(bs), "sum_total"),
      fact("balls", "balls", legalCount(bs), seqs(bs.filter((b) => b.legal)), "count_legal"),
    ],
  };
}

export function phase(ctx: Ctx, which?: Phase): ToolResult {
  const inn = currentInnings(ctx);
  const last = inn[inn.length - 1];
  if (!last) return { variant: "not_reached", facts: [] };
  const ph: Phase = which ?? (last.over <= 6 ? "powerplay" : last.over <= 15 ? "middle" : "death");
  const [lo, hi] = PHASE_OVERS[ph];
  const bs = inn.filter((b) => b.over >= lo && b.over <= hi);
  if (!bs.length) return { variant: "not_reached", facts: [fact("phase", "label", PHASE_LABEL[ph], [], "none")] };
  const wk = bs.filter((b) => b.wicket);
  return {
    variant: "default",
    facts: [
      fact("phase", "label", PHASE_LABEL[ph], [], "none"),
      fact("runs", "runs", sum(bs, total), seqs(bs), "sum_total"), fact("wickets", "wickets", wk.length, seqs(wk), "count"),
    ],
  };
}

export function lastWicket(ctx: Ctx): ToolResult {
  const inn = currentInnings(ctx);
  let at = -1;
  for (let i = inn.length - 1; i >= 0; i--) if (inn[i]!.wicket) { at = i; break; }
  if (at < 0) return { variant: "none", facts: [] };
  const b = inn[at]!;
  const upTo = inn.slice(0, at + 1);
  const w = b.wicket!;
  const common = [
    nameFact("player", w.out, [b.seq]),
    fact("runs", "runs", sum(upTo, total), seqs(upTo), "sum_total"),
    fact("overs", "overs", fmtOvers(legalCount(upTo)), seqs(upTo.filter((x) => x.legal)), "overs"),
  ];
  if (w.kind === "runout") return { variant: "runout", facts: common };
  return { variant: "default", facts: [...common, fact("how", "label", w.kind === "lbw" ? "lbw" : w.kind, [b.seq], "none"), nameFact("player2", b.bowler, [b.seq])] };
}

/** The first wicket of an innings, or of one over of it when an over is asked about. */
export function firstWicket(ctx: Ctx, args: { over?: number; current?: boolean; inOver?: boolean; team?: string }): ToolResult {
  const inn = inningsOf(ctx, args.team);
  const n = args.inOver ? overNumber(inn, args.over, args.current) : args.over;
  const b = inn.find((x) => x.wicket && (n === undefined || x.over === n));
  if (!b) return { variant: "none", facts: [] };
  const w = b.wicket!;
  const common = [nameFact("player", w.out, [b.seq]), fact("over", "over", b.over, [b.seq], "none")];
  if (w.kind === "runout") return { variant: "runout", facts: common };
  return { variant: "default", facts: [...common, fact("how", "label", w.kind, [b.seq], "none"), nameFact("player2", b.bowler, [b.seq])] };
}

export function boundaries(ctx: Ctx): ToolResult {
  const inn = currentInnings(ctx);
  const fours = inn.filter((b) => b.runsBat === 4);
  const sixes = inn.filter((b) => b.runsBat === 6);
  if (!inn.length || (!fours.length && !sixes.length)) return { variant: "none", facts: [] };
  return {
    variant: "default",
    facts: [fact("fours", "fours", fours.length, seqs(fours), "count"), fact("sixes", "sixes", sixes.length, seqs(sixes), "count")],
  };
}

export function requiredRate(ctx: Ctx): ToolResult {
  const inn = currentInnings(ctx);
  const last = inn[inn.length - 1];
  if (!last || last.innings === 1 || last.score.target === null) return { variant: "first_innings", facts: [] };
  const needed = last.score.target - last.score.runs;
  const left = MAX_BALLS - last.score.legalBalls;
  if (needed <= 0) return { variant: "won", facts: [] };
  if (left <= 0 || last.runEnd) return { variant: "finished", facts: [] };
  return {
    variant: "default",
    facts: [
      fact("runs", "runs", needed, seqs(inn), "none"),
      fact("balls", "balls", left, seqs(inn.filter((b) => b.legal)), "balls_left"),
      fact("rate", "rate", round2((needed * 6) / left), seqs(inn), "none"),
    ],
  };
}

export function compareBatters(ctx: Ctx, a: string, b: string): ToolResult {
  const one = batter(ctx, a);
  const two = batter(ctx, b);
  if (one.variant === "not_batted") return { variant: "not_batted", facts: [nameFact("player", a)] };
  if (two.variant === "not_batted") return { variant: "not_batted", facts: [nameFact("player", b)] };
  const rename = (f: FactDraft) => ({ ...f, slot: `${f.slot}2` });
  const pick = (r: ToolResult, n: string) => r.facts.filter((f) => ["player", "runs", "balls"].includes(f.slot)).map((f) => (n === "2" ? rename(f) : f));
  return { variant: "default", facts: [...pick(one, "1"), ...pick(two, "2")] };
}

export function clarify(names: string[]): ToolResult {
  return { variant: "default", facts: [nameFact("player", names[0] ?? ""), nameFact("player2", names[1] ?? "")] };
}

/** Runs one tool call. The router has already turned names into exact squad names. */
export function runTool(ctx: Ctx, call: ToolCall): ToolResult {
  const a = call.args;
  switch (call.tool) {
    case "score": return score(ctx);
    case "top_scorer": return topScorer(ctx, call.args.team);
    case "top_wicket_taker": return topWicketTaker(ctx, call.args.team);
    case "batter": return a.name ? batter(ctx, a.name) : { variant: "cannot", facts: [] };
    case "bowler": return a.name ? bowler(ctx, a.name) : { variant: "cannot", facts: [] };
    case "over_summary": return overSummary(ctx, a.over, a.current, a.team);
    case "first_wicket": return firstWicket(ctx, a);
    case "partnership": return partnership(ctx);
    case "phase": return phase(ctx, a.phase);
    case "last_wicket": return lastWicket(ctx);
    case "boundaries": return boundaries(ctx);
    case "required_rate": return requiredRate(ctx);
    case "compare_batters": return a.name && a.name2 ? compareBatters(ctx, a.name, a.name2) : { variant: "cannot", facts: [] };
    case "clarify": return clarify(a.names ?? []);
    case "cannot_answer": return { variant: "default", facts: [] };
  }
}
