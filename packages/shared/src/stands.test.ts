import { describe, expect, it } from "vitest";
import { EMPTY, LATER, LOST, SLOT_MS, ballStats, decodeSeats, encodeDelay, encodeSeats, lightOrder, litAtMs, seatLayout, slotOfSeat, standsRunSchema } from "./stands.js";

describe("stands bytes", () => {
  it("a delay becomes one byte of 8 ms steps and never collides with the markers", () => {
    expect(encodeDelay(0)).toBe(1);
    expect(encodeDelay(8)).toBe(1);
    expect(encodeDelay(100)).toBe(13);
    expect(encodeDelay(5000)).toBe(253);
    expect(encodeDelay(-30)).toBe(1);
    for (const ms of [0, 1, 7, 8, 250, 2023, 2024, 99_999]) expect([EMPTY, LATER, LOST]).not.toContain(encodeDelay(ms));
  });

  it("seats survive base64 both ways, and a wrong length is refused", () => {
    const bytes = Uint8Array.from({ length: 60_000 }, (_, i) => i % 256);
    expect(decodeSeats(encodeSeats(bytes), 30_000)).toEqual(bytes);
    expect(() => decodeSeats(encodeSeats(bytes), 10)).toThrow();
  });

  it("a seat goes to its half; seats past the recorded ones have no slot", () => {
    expect(slotOfSeat(0, 500)).toBe(0);
    expect(slotOfSeat(499, 500)).toBe(499);
    expect(slotOfSeat(500, 500)).toBeNull();
    expect(slotOfSeat(10_000, 500)).toBe(500);
    expect(slotOfSeat(10_499, 500)).toBe(999);
    expect(slotOfSeat(10_500, 500)).toBeNull();
  });

  it("the numbers come from the bytes: connected, reconnecting, lost and the 99th percentile", () => {
    const b = new Uint8Array(205);
    for (let i = 0; i < 100; i++) b[i] = i < 99 ? 5 : 50;
    b[100] = LATER; b[101] = LATER; b[102] = LOST;
    const s = ballStats(b);
    expect(s).toEqual({ connected: 100, reconnecting: 2, lost: 1, p99Ms: 40 });
    expect(ballStats(new Uint8Array(10)).p99Ms).toBeNull();
  });

  it("seats light smallest delay first, and one that is slower than the slot still lights inside it", () => {
    const b = Uint8Array.from([9, 0, 3, LATER, 3, LOST, 200]);
    expect([...lightOrder(b)]).toEqual([2, 4, 0, 6]);
    expect(litAtMs(10)).toBe(800);
    expect(litAtMs(253)).toBeLessThan(SLOT_MS);
  });
});

describe("stands layout", () => {
  it("every seat sits inside the oval, the left half left of the middle and the right half right of it", () => {
    for (const perHalf of [1, 7, 500, 10_000]) {
      const l = seatLayout(perHalf, 1000, 600);
      for (let i = 0; i < perHalf * 2; i++) {
        const dx = (l.x[i]! - 500) / 500, dy = (l.y[i]! - 300) / 300;
        expect(dx * dx + dy * dy, `seat ${i} of ${perHalf}`).toBeLessThanOrEqual(1);
        if (i < perHalf) expect(l.x[i]!).toBeLessThanOrEqual(500.001); else expect(l.x[i]!).toBeGreaterThanOrEqual(499.999);
      }
    }
  });

  it("the layout is the same every time, and the pitch is left empty", () => {
    const a = seatLayout(2000, 800, 500), b = seatLayout(2000, 800, 500);
    expect(a.x).toEqual(b.x);
    for (let i = 0; i < 4000; i++) {
      const dx = (a.x[i]! - 400) / 400, dy = (a.y[i]! - 250) / 250;
      expect(Math.hypot(dx, dy)).toBeGreaterThan(0.25);
    }
  });
});

describe("stands run file", () => {
  it("accepts a good file and refuses a bad one", () => {
    const ok = { version: 1, recordedAt: "2026-12-25T10:00:00Z", match: "lab", source: { fans: 2, servers: 2 }, perHalf: 1, balls: [{ seq: 1, atMs: 0, seats: encodeSeats(new Uint8Array(2)) }] };
    expect(standsRunSchema.safeParse(ok).success).toBe(true);
    expect(standsRunSchema.safeParse({ ...ok, perHalf: 10_001 }).success).toBe(false);
    expect(standsRunSchema.safeParse({ ...ok, balls: [] }).success).toBe(false);
    expect(standsRunSchema.safeParse({ ...ok, version: 2 }).success).toBe(false);
  });
});
