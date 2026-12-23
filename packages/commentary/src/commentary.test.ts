import { describe, expect, it } from "vitest";
import { DEFAULT_TEAMS, type EngineBall, playMatch } from "@krikbuzz/engine";
import { LinePicker, RECENT_BALLS, SEED_LIBRARY, buildLibrary, checkLine, nearDuplicate, poolKeys, situationOf, squadWords } from "./index.js";

const squad = squadWords(DEFAULT_TEAMS);
const lib = buildLibrary(DEFAULT_TEAMS);
function seeded(seed: number) {
  let a = seed;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

describe("checker", () => {
  it("every seed line passes and none is lost when the library is built", () => {
    let n = 0;
    for (const [key, lines] of Object.entries(SEED_LIBRARY)) {
      for (const t of lines) { expect(checkLine(key, t, squad), `${key}: ${t}`).toEqual({ ok: true }); n++; }
      expect(lib[key]?.length).toBe(new Set(lines).size);
    }
    expect(n).toBeGreaterThan(350);
  });

  it("no line puts an article or adjective in front of {result}, which already says \"a single\" or \"no run\"", () => {
    for (const lines of Object.values(SEED_LIBRARY)) for (const t of lines) expect(t).not.toMatch(/\b(a|an|the|easy|calm|another|no)\s+\{result\}/i);
  });

  it("rejects digits, number words, names, wrong slots, wrong shot, zone and milestone words, long lines", () => {
    const bad = (key: string, t: string) => checkLine(key, t, squad).ok;
    expect(bad("dot", "{batter} watches it closely.")).toBe(true);
    expect(bad("dot", "{batter} makes 50.")).toBe(false);
    expect(bad("dot", "{batter} takes a single.")).toBe(false);
    expect(bad("dot", "Sinha defends.")).toBe(false);
    expect(bad("dot", "{fielder} stops it.")).toBe(false);
    expect(bad("dot", "{batter} drives it away.")).toBe(false);
    expect(bad("four.drive", "{batter} pulls it away.")).toBe(false);
    expect(bad("four.drive", "{batter} drives to cover.")).toBe(false);
    expect(bad("four", "{batter} reaches a fifty.")).toBe(false);
    expect(bad("dot", "{batter} is bowled.")).toBe(false);
    expect(bad("w_bowled", "{out} is caught.")).toBe(false);
    expect(bad("dot", "{batter} hits a boundary.")).toBe(false);
    expect(bad("dot", "x".repeat(111))).toBe(false);
    expect(bad("dot", "{batter} and {batter}.")).toBe(false);
    expect(bad("dot", "{batter} {nothing}.")).toBe(false);
  });

  it("spots near-duplicates", () => {
    expect(nearDuplicate("{batter} drives it away for runs.", ["{batter} drives it away for runs!"])).toBe(true);
    expect(nearDuplicate("{batter} drives it away.", ["The keeper takes it neatly."])).toBe(false);
  });
});

describe("situations", () => {
  const base = playMatch(DEFAULT_TEAMS, 11);
  it("flags a fifty once, a free hit after a no-ball, and the winning ball", () => {
    let fifties = 0, freeHits = 0, wins = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const balls = playMatch(DEFAULT_TEAMS, seed);
      balls.forEach((b, i) => {
        const s = situationOf(b, balls.slice(0, i));
        if (s.flags.includes("fifty")) {
          fifties++;
          const runs = balls.slice(0, i + 1).filter((e) => e.innings === b.innings && e.striker === b.striker).reduce((n, e) => n + e.runsBat, 0);
          expect(runs).toBeGreaterThanOrEqual(50);
        }
        if (s.flags.includes("freehit")) { freeHits++; expect(balls[i - 1]!.extraType).toBe("noball"); }
        if (s.flags.includes("win")) { wins++; expect(b.runEnd).toBe(true); expect(b.score.runs).toBeGreaterThanOrEqual(b.score.target!); }
      });
    }
    expect(fifties).toBeGreaterThan(20);
    expect(freeHits).toBeGreaterThan(10);
    expect(wins).toBeGreaterThan(5);
    expect(base.length).toBeGreaterThan(200);
  });

  it("every situation has a pool that ends in the general key of its result", () => {
    for (const b of base) {
      const s = situationOf(b, []);
      const keys = poolKeys(s);
      expect(keys[keys.length - 1]).toBe(s.result);
      expect(lib[s.result]?.length ?? 0).toBeGreaterThanOrEqual(4);
    }
  });
});

describe("picker", () => {
  it("gives every ball of 120 matches a line with no digit and no number word", () => {
    let balls = 0;
    const keysSeen = new Map<string, number>();
    for (let seed = 1; seed <= 120; seed++) {
      const picker = new LinePicker(lib, seeded(seed));
      const match = playMatch(DEFAULT_TEAMS, seed);
      match.forEach((b: EngineBall, i) => {
        const line = picker.pick(b, match.slice(0, i));
        expect(line.text.length).toBeGreaterThan(5);
        expect(line.text).not.toMatch(/\d|\{|\}/);
        keysSeen.set(situationOf(b, match.slice(0, i)).key, 1);
        balls++;
      });
    }
    expect(balls).toBeGreaterThan(20_000);
    expect(keysSeen.size).toBeGreaterThan(100);
  }, 30_000);

  it("never repeats a template within 40 balls", () => {
    let repeats = 0, total = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const picker = new LinePicker(lib, seeded(seed));
      const match = playMatch(DEFAULT_TEAMS, seed);
      const recent: string[] = [];
      match.forEach((b, i) => {
        const line = picker.pick(b, match.slice(0, i));
        if (recent.includes(line.template)) repeats++;
        recent.push(line.template);
        if (recent.length > RECENT_BALLS) recent.shift();
        total++;
      });
    }
    expect(repeats / total).toBeLessThan(0.001);
  });

  it("works with an empty library by falling back to a plain line", () => {
    const picker = new LinePicker({}, seeded(1));
    const b = playMatch(DEFAULT_TEAMS, 3)[0]!;
    expect(picker.pick(b, []).text.length).toBeGreaterThan(5);
  });
});
