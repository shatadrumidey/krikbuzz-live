import { describe, expect, it } from "vitest";
import { LATER, LOST, SLOT_MS, encodeSeats, standsRunSchema } from "@krikbuzz/shared/stands";
import { describeBall, prepare, slotAt } from "./playback.js";

const ball = (seq: number, cells: number[]) => ({ seq, atMs: seq * 2500, seats: encodeSeats(Uint8Array.from(cells)) });
const run = standsRunSchema.parse({
  version: 1, recordedAt: "2026-12-25T10:00:00Z", match: "lab", source: { fans: 4, servers: 2 }, perHalf: 2,
  balls: [ball(1, [5, 5, 5, 5]), ball(2, [5, 5, LATER, LATER]), ball(3, [5, 5, LATER, LATER]), ball(4, [5, 5, 5, LOST])],
});

describe("playback", () => {
  it("counts connected, reconnecting and lost per ball, and lost adds up", () => {
    const v = prepare(run);
    expect(v.stats.map((s) => [s.connected, s.reconnecting, s.lost])).toEqual([[4, 0, 0], [2, 2, 0], [2, 2, 0], [3, 0, 1]]);
    expect(v.lostSoFar).toEqual([0, 0, 0, 1]);
  });

  it("finds the ball and the time inside its slot, and loops", () => {
    expect(slotAt(0, 4)).toEqual({ ball: 0, inSlot: 0 });
    expect(slotAt(SLOT_MS + 123, 4)).toEqual({ ball: 1, inSlot: 123 });
    expect(slotAt(4 * SLOT_MS + 5, 4)).toEqual({ ball: 0, inSlot: 5 });
    expect(slotAt(-1, 4).ball).toBe(3);
  });

  it("says the numbers as text", () => {
    const v = prepare(run);
    expect(describeBall(v, 1)).toBe("Ball 2 of 4. 2 fans connected, 2 reconnecting, slowest 1 in 100 took 40 milliseconds, 0 balls lost so far.");
    expect(describeBall(v, 3)).toContain("1 ball lost so far");
  });
});
