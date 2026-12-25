import { EMPTY, LATER, LOST, type StandsRun, SEATS_PER_HALF_MAX, decodeSeats, encodeDelay, encodeSeats, slotOfSeat } from "@krikbuzz/shared/stands";
import { NOT_LIVE } from "./config.js";

type Series = { length: number; at(i: number): number };
export type RecordedFan = { seat: number; seqs: Series; delays: Series; checkTail: boolean };

export type RecordInput = {
  fans: RecordedFan[];
  /** Every ball the database holds from the first any fan saw, in order, with when it was bowled. */
  reference: Array<{ seq: number; bowledAt: number }>;
  /** The newest ball that a fan still connected at the end must have. */
  refEnd: number;
  match: string; servers: number; recordedAt: string; machine?: string; note?: string;
};

const LIVE_SHARE = 0.9;

/** Drops the balls at the start until most fans got one live: a new fan catches up on the whole previous run first, and fans still joining would look like an outage. */
export function trimToLive(run: StandsRun): StandsRun {
  const live = (b: StandsRun["balls"][number]) => {
    const seats = decodeSeats(b.seats, run.perHalf).filter((v) => v !== EMPTY);
    return seats.length > 0 && seats.filter((v) => v < LATER).length >= seats.length * LIVE_SHARE;
  };
  const first = run.balls.findIndex(live);
  if (first <= 0) return run;
  const balls = run.balls.slice(first);
  return { ...run, balls: balls.map((b) => ({ ...b, atMs: b.atMs - balls[0]!.atMs })) };
}

/**
 * One byte per seat per ball, from what the fans measured. A ball a fan got live is its delay; one it got by catching up is
 * "later"; one missing from the middle of its run (or from the end, for a fan still connected) is "never arrived"; before
 * the fan's first ball, and after it left, the seat is empty.
 */
export function buildStandsRun(r: RecordInput): StandsRun | null {
  const seated = r.fans.filter((f) => f.seat >= 0 && f.seqs.length > 0);
  if (!seated.length || !r.reference.length) return null;
  const perHalf = Math.max(1, ...[0, 1].map((half) => Math.max(0, ...seated.filter((f) => (f.seat >= SEATS_PER_HALF_MAX ? 1 : 0) === half).map((f) => f.seat - half * SEATS_PER_HALF_MAX + 1))));
  const index = new Map(r.reference.map((b, i) => [b.seq, i]));
  const grid = r.reference.map(() => new Uint8Array(perHalf * 2));
  for (const f of seated) {
    const slot = slotOfSeat(f.seat, perHalf);
    if (slot === null) continue;
    const first = f.seqs.at(0), last = f.seqs.at(f.seqs.length - 1);
    const cells = new Map<number, number>();
    for (let k = 0; k < f.seqs.length; k++) cells.set(f.seqs.at(k), f.delays.at(k) === NOT_LIVE ? LATER : encodeDelay(f.delays.at(k)));
    r.reference.forEach((b, i) => {
      const got = cells.get(b.seq);
      const value = got ?? (b.seq > first && b.seq < last ? LOST : b.seq > last && f.checkTail && b.seq <= r.refEnd ? LOST : EMPTY);
      const row = grid[i]!;
      if (row[slot] === EMPTY || (value !== EMPTY && value !== LATER && value !== LOST)) row[slot] = value;
    });
  }
  const t0 = r.reference[0]!.bowledAt;
  return trimToLive({
    version: 1, recordedAt: r.recordedAt, match: r.match,
    source: { fans: seated.length, servers: r.servers, machine: r.machine, note: r.note },
    perHalf,
    balls: r.reference.map((b, i) => ({ seq: b.seq, atMs: Math.max(0, b.bowledAt - t0), seats: encodeSeats(grid[index.get(b.seq)!]!) })),
  });
}
