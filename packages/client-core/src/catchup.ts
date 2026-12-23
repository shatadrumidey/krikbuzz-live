import type { Ball } from "@krikbuzz/shared";

export const MIN_BALLS_FOR_STRIP = 2;
export const COLLAPSE_ABOVE = 30;

type Counted = Pick<Ball, "runsBat" | "extras" | "wicket" | "innings" | "over">;

export type Missed = { balls: number; runs: number; wickets: number; text: string };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "You missed 14 balls: 23 runs, 1 wicket", worked out from the replayed balls. Under 2 balls, nothing. */
export function summarizeMissed(replayed: ReadonlyArray<Counted>): Missed | null {
  if (replayed.length < MIN_BALLS_FOR_STRIP) return null;
  const runs = replayed.reduce((n, b) => n + b.runsBat + b.extras, 0);
  const wickets = replayed.filter((b) => b.wicket).length;
  return { balls: replayed.length, runs, wickets, text: `You missed ${plural(replayed.length, "ball", "balls")}: ${plural(runs, "run", "runs")}, ${plural(wickets, "wicket", "wickets")}` };
}

export type OverRow = { innings: 1 | 2; over: number; balls: number; runs: number; wickets: number };

/** Over 30 missed balls: one row per over in the feed instead of one per ball. Null when the balls fit as they are. */
export function collapseByOver(replayed: ReadonlyArray<Counted>): OverRow[] | null {
  if (replayed.length <= COLLAPSE_ABOVE) return null;
  const rows: OverRow[] = [];
  for (const b of replayed) {
    const last = rows[rows.length - 1];
    if (last && last.innings === b.innings && last.over === b.over) {
      last.balls++; last.runs += b.runsBat + b.extras; if (b.wicket) last.wickets++;
    } else rows.push({ innings: b.innings, over: b.over, balls: 1, runs: b.runsBat + b.extras, wickets: b.wicket ? 1 : 0 });
  }
  return rows;
}
