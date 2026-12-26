import { describe, expect, it } from "vitest";
import { DEFAULT_TEAMS, playMatch } from "@krikbuzz/engine";
import type { Ball } from "@krikbuzz/shared";
import { OVER_MS, chaseText, lockMsLeft, markOf, openOver, pickState, runsOf } from "./view.js";

const T0 = 1_800_000_000_000;
const all = playMatch(DEFAULT_TEAMS, 21).map((b, i) => ({ type: "ball", matchId: "demo", seq: i + 1, runId: 7, bowledAt: new Date(T0 + i * 2500).toISOString(), ...b }) as Ball);
const firstOver = all.filter((b) => b.innings === 1 && b.over === 1);
const firstEnd = all.findIndex((b) => b.inningsEnd);

describe("open over", () => {
  it("is always the over after the one being bowled", () => {
    expect(openOver(undefined)).toBeNull();
    expect(openOver(all[0])).toEqual({ runId: 7, innings: 1, over: 2 });
    expect(openOver(all[firstEnd])).toEqual({ runId: 7, innings: 2, over: 1 });
    expect(openOver(all[all.length - 1])).toEqual({ runId: 8, innings: 1, over: 1 });
  });

  it("counts down to the first ball of that over", () => {
    expect(lockMsLeft(all.slice(0, 1), T0)).toBe(Math.min(OVER_MS, 6 * 2500));
    const end = firstOver[firstOver.length - 1]!;
    expect(lockMsLeft(firstOver, Date.parse(end.bowledAt) + 1000)).toBe(1500);
    expect(lockMsLeft(firstOver, Date.parse(end.bowledAt) + 9000)).toBe(0);
  });
});

describe("a saved pick", () => {
  const pick = { runId: 7, innings: 1 as const, over: 1, bucket: "6-10" as const };
  it("waits, locks and is then scored from the balls on screen only", () => {
    expect(pickState({ ...pick, over: 2 }, firstOver).kind).toBe("waiting");
    expect(pickState(pick, firstOver.slice(0, -1)).kind).toBe("locked");
    const done = pickState(pick, firstOver);
    expect(done).toMatchObject({ kind: "scored", runs: runsOf(firstOver) });
  });
  it("is void when its over is never bowled", () => {
    expect(pickState({ ...pick, over: 20 }, all.slice(0, firstEnd + 2)).kind).toBe(all.slice(0, firstEnd + 1).some((b) => b.over === 20) ? "scored" : "void");
  });
});

describe("words", () => {
  it("marks extras and wickets", () => {
    const base = all[0]!;
    expect(markOf({ ...base, wicket: null, extraType: "wide", extras: 1 })).toBe("wd");
    expect(markOf({ ...base, wicket: null, extraType: "noball", extras: 1, runsBat: 4 })).toBe("4nb");
    expect(markOf({ ...base, wicket: null, extraType: "legbye", extras: 2, runsBat: 0 })).toBe("2lb");
    expect(markOf({ ...base, wicket: { kind: "bowled", out: "A" } })).toBe("W");
  });
  it("says the chase, then the result", () => {
    const names = ["Patna Pythons", "Mumbai Monsoons"] as const;
    expect(chaseText(all[0], names)).toBeNull();
    expect(chaseText(all[firstEnd + 1], names)).toMatch(/^Target \d+, need \d+ from \d+ balls$/);
    expect(chaseText(all[all.length - 1], names)).toMatch(/won by|tied/);
  });
});
