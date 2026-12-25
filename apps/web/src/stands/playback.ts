import { type BallStats, SLOT_MS, type StandsRun, ballStats, decodeSeats, standsRunSchema } from "@krikbuzz/shared/stands";

export type RunView = {
  run: StandsRun;
  /** The seats of ball i, decoded the first time they are needed. */
  bytes: (i: number) => Uint8Array;
  stats: BallStats[];
  /** Fan-balls that never arrived, up to and including ball i. */
  lostSoFar: number[];
};

export async function loadRun(url: string): Promise<RunView> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`the recorded run could not be loaded (${res.status})`);
  return prepare(standsRunSchema.parse(await res.json()));
}

export function prepare(run: StandsRun): RunView {
  const cache: Array<Uint8Array | undefined> = [];
  const bytes = (i: number) => (cache[i] ??= decodeSeats(run.balls[i]!.seats, run.perHalf));
  const stats = run.balls.map((_, i) => ballStats(bytes(i)));
  let lost = 0;
  const lostSoFar = stats.map((s) => (lost += s.lost));
  return { run, bytes, stats, lostSoFar };
}

/** Which ball is on screen, and how far into its slot, after this many ms of playback. The run loops. */
export function slotAt(elapsedMs: number, balls: number): { ball: number; inSlot: number } {
  const total = balls * SLOT_MS;
  const t = ((elapsedMs % total) + total) % total;
  return { ball: Math.floor(t / SLOT_MS), inSlot: t % SLOT_MS };
}

const n = (v: number) => v.toLocaleString("en-GB");

/** The same numbers the screen shows, as one sentence for a screen reader. */
export function describeBall(view: RunView, i: number): string {
  const s = view.stats[i]!;
  const slowest = s.p99Ms === null ? "no live balls" : `slowest 1 in 100 took ${s.p99Ms} milliseconds`;
  return `Ball ${i + 1} of ${view.run.balls.length}. ${n(s.connected)} fans connected, ${n(s.reconnecting)} reconnecting, ${slowest}, ${n(view.lostSoFar[i]!)} ${view.lostSoFar[i] === 1 ? "ball" : "balls"} lost so far.`;
}
