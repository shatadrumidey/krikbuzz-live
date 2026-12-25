import { describe, expect, it } from "vitest";
import { EMPTY, LATER, LOST, decodeSeats, encodeDelay } from "@krikbuzz/shared/stands";
import { NOT_LIVE } from "./config.js";
import { buildStandsRun } from "./record.js";

const s = (xs: number[]) => ({ length: xs.length, at: (i: number) => xs[i]! });
const reference = [10, 11, 12, 13, 14].map((seq, i) => ({ seq, bowledAt: 1_000_000 + i * 2500 }));
const base = { reference, refEnd: 14, match: "lab", servers: 2, recordedAt: "2026-12-25T10:00:00.000Z" };
const cell = (run: NonNullable<ReturnType<typeof buildStandsRun>>, ball: number, slot: number) => decodeSeats(run.balls[ball]!.seats, run.perHalf)[slot];

describe("recording a run for The Stands", () => {
  it("a live ball is its delay, a catch-up ball is later, a missing one is lost, and the seat is empty before and after", () => {
    const run = buildStandsRun({
      ...base,
      fans: [
        { seat: 0, seqs: s([10, 11, 12, 13, 14]), delays: s([40, 80, 120, 16, 200]), checkTail: true },
        { seat: 1, seqs: s([11, 12, 14]), delays: s([50, NOT_LIVE, 60]), checkTail: false },
        { seat: 10_000, seqs: s([12, 13]), delays: s([30, 30]), checkTail: true },
      ],
    })!;
    expect(run.perHalf).toBe(2);
    expect(run.balls.map((b) => b.atMs)).toEqual([0, 2500, 5000, 7500, 10_000]);
    expect([0, 1, 2, 3, 4].map((i) => cell(run, i, 0))).toEqual([40, 80, 120, 16, 200].map(encodeDelay));
    expect([0, 1, 2, 3, 4].map((i) => cell(run, i, 1))).toEqual([EMPTY, encodeDelay(50), LATER, LOST, encodeDelay(60)]);
    expect([0, 1, 2, 3, 4].map((i) => cell(run, i, 2))).toEqual([EMPTY, EMPTY, encodeDelay(30), encodeDelay(30), LOST]);
  });

  it("starts at the first ball most fans got live, so fans still joining do not look like an outage", () => {
    const joining = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((seat) => ({ seat, seqs: s([10, 11, 12, 13]), delays: s(seat < 8 ? [NOT_LIVE, 20, 20, 20] : [20, 20, 20, 20]), checkTail: false }));
    const run = buildStandsRun({ ...base, fans: joining })!;
    expect(run.balls.map((b) => b.seq)).toEqual([11, 12, 13, 14]);
    expect(run.balls[0]!.atMs).toBe(0);
  });

  it("seats of the second server go to the right half, whatever the number of seats used", () => {
    const run = buildStandsRun({ ...base, fans: [{ seat: 0, seqs: s([10]), delays: s([8]), checkTail: false }, { seat: 10_003, seqs: s([10]), delays: s([8]), checkTail: false }] })!;
    expect(run.perHalf).toBe(4);
    expect(cell(run, 0, 0)).toBe(1);
    expect(cell(run, 0, 4 + 3)).toBe(1);
  });

  it("starts at the first ball anyone got live, and counts time from there", () => {
    const run = buildStandsRun({ ...base, fans: [{ seat: 0, seqs: s([10, 11, 12, 13, 14]), delays: s([NOT_LIVE, NOT_LIVE, 40, 40, 40]), checkTail: true }] })!;
    expect(run.balls.map((b) => b.seq)).toEqual([12, 13, 14]);
    expect(run.balls.map((b) => b.atMs)).toEqual([0, 2500, 5000]);
  });

  it("returns nothing when nobody connected", () => {
    expect(buildStandsRun({ ...base, fans: [{ seat: -1, seqs: s([]), delays: s([]), checkTail: true }] })).toBeNull();
  });
});
