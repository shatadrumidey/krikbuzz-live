import { describe, expect, it } from "vitest";
import { SHARES } from "./config.js";
import { fastBall, readMoment } from "./parse.js";
import { makeRng } from "./rng.js";
import { countsFor } from "./run.js";
import { Histogram, Int32Series } from "./series.js";
import { FAN_TYPES } from "./types/registry.js";
import { verifyFan } from "./verify.js";

const ball = { type: "ball", matchId: "lab", seq: 1234, runId: 2, innings: 1, over: 4, ballInOver: 3, overLabel: "3.3", legal: true, striker: "A", nonStriker: "B", bowler: "C", runsBat: 4, extras: 0, extraType: null, wicket: null, shot: "cut", zone: "point", speedKph: 130, overEnd: false, inningsEnd: false, runEnd: false, score: { runs: 20, wickets: 0, legalBalls: 21, target: null }, bowledAt: "2026-12-24T10:11:12.345Z" };
const seriesOf = (xs: number[]) => { const s = new Int32Series(2); xs.forEach((x) => s.push(x)); return s; };

describe("reading messages without parsing them", () => {
  it("finds seq and bowledAt in a ball and ignores everything else", () => {
    expect(fastBall(JSON.stringify(ball))).toEqual({ seq: 1234, bowledAt: Date.parse(ball.bowledAt) });
    expect(fastBall(JSON.stringify({ type: "commentary", ballSeq: 5, text: "seq" }))).toBeNull();
    expect(fastBall(JSON.stringify({ type: "chat_batch", messages: [], hidden: 0 }))).toBeNull();
    expect(fastBall("garbage")).toBeNull();
  });
  it("the full read agrees with the fast read", () => {
    const m = readMoment(JSON.stringify({ ...ball, wicket: { kind: "bowled", out: "A" }, overEnd: true }))!;
    expect(m).toMatchObject({ seq: 1234, over: 4, innings: 1, overEnd: true, wicket: true, runs: 4 });
  });
});

describe("verification against the database", () => {
  const ref = new Set([10, 11, 12, 13, 14, 15]);
  it("accepts a complete run, a late joiner and an early leaver", () => {
    expect(verifyFan(seriesOf([10, 11, 12, 13, 14, 15]), ref, 15)).toMatchObject({ missing: 0, repeated: 0, outOfOrder: 0 });
    expect(verifyFan(seriesOf([13, 14, 15]), ref, 15).missing).toBe(0);
    expect(verifyFan(seriesOf([10, 11, 12]), ref, 0).missing).toBe(0);
  });
  it("catches a gap, a tail shortfall, a repeat, a reorder and a ball the database does not have", () => {
    expect(verifyFan(seriesOf([10, 11, 13, 14, 15]), ref, 15).missing).toBe(1);
    expect(verifyFan(seriesOf([10, 11, 12]), ref, 15).missing).toBe(3);
    expect(verifyFan(seriesOf([10, 11, 11, 12]), ref, 0).repeated).toBe(1);
    expect(verifyFan(seriesOf([10, 12, 11, 13]), ref, 0)).toMatchObject({ outOfOrder: 1, missing: 0 });
    expect(verifyFan(seriesOf([10, 11, 99]), ref, 0).unknown).toBe(1);
  });
});

describe("numbers", () => {
  it("histogram percentiles", () => {
    const h = new Histogram(1000);
    for (let i = 1; i <= 100; i++) h.add(i);
    expect(h.percentile(50)).toBe(50);
    expect(h.percentile(99)).toBe(99);
    expect(h.max).toBe(100);
  });
  it("the same seed gives the same crowd", () => {
    const a = makeRng(9), b = makeRng(9), c = makeRng(10);
    const xs = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(xs);
    expect(c()).not.toBe(xs[0]);
  });
  it("counts add up to the number of fans for any total", () => {
    for (const total of [1, 7, 50, 999, 10_000]) {
      const c = countsFor(total, SHARES);
      expect(Object.values(c).reduce((a, b) => a + b, 0)).toBe(total);
    }
    expect(countsFor(10_000, SHARES)).toMatchObject({ steady: 4500, rusher: 2000, tunnel: 1200, lastsecond: 1000, chatter: 800, slowphone: 400, troll: 100 });
  });
});

describe("fan types", () => {
  it("shares add up to one and every share has a type", () => {
    expect(Object.values(SHARES).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    for (const k of Object.keys(SHARES)) expect(FAN_TYPES[k]?.name).toBe(k);
  });
  it("arrival is repeatable and inside the run", () => {
    for (const t of Object.values(FAN_TYPES)) {
      const first = [1, 2, 3].map((i) => t.arrival(makeRng(i), { durationMs: 180_000, mode: "match-day" }));
      const again = [1, 2, 3].map((i) => t.arrival(makeRng(i), { durationMs: 180_000, mode: "match-day" }));
      expect(again).toEqual(first);
      for (const a of first) expect("at" in a ? a.at : a.orBy).toBeLessThanOrEqual(180_000);
    }
  });
  it("types that call the API ask for a token", () => {
    for (const k of ["lastsecond", "chatter", "troll"]) expect(FAN_TYPES[k]!.needsToken).toBe(true);
  });
});
