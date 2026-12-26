import { describe, expect, it } from "vitest";
import { type Ball, type ServerMessage } from "@krikbuzz/shared";
import { LiveStore, ServerClock, chipLabel, collapseByOver, headline, nudge, parseOverLabel, predictionsAllowed, summarizeMissed, syncFromOver, NO_MATCH_MESSAGE } from "./index.js";
import { Gate } from "./gate.js";

/** A clock and timers that only move when the test says so. */
function fakeTime(start = 1_000_000) {
  let now = start;
  let timers: Array<{ at: number; fn: () => void; id: number }> = [];
  let id = 0;
  return {
    now: () => now,
    timers: {
      set: (fn: () => void, ms: number) => { const t = { at: now + ms, fn, id: ++id }; timers.push(t); return t.id; },
      clear: (h: unknown) => { timers = timers.filter((t) => t.id !== h); },
    },
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
        if (!due) break;
        timers = timers.filter((t) => t !== due);
        now = due.at;
        due.fn();
      }
      now = end;
    },
  };
}

const BASE = 1_000_000;
function mkBall(seq: number, at: number, over: Partial<Ball> = {}): Ball {
  const legalBalls = seq;
  return {
    type: "ball", matchId: "demo", seq, runId: 1, innings: 1, over: Math.floor((seq - 1) / 6) + 1, ballInOver: ((seq - 1) % 6) + 1,
    overLabel: `${Math.floor((seq - 1) / 6)}.${((seq - 1) % 6) + 1}`, legal: true, striker: "A", nonStriker: "B", bowler: "C",
    runsBat: 1, extras: 0, extraType: null, wicket: null, shot: "defended", zone: "bowler", speedKph: 130,
    overEnd: seq % 6 === 0, inningsEnd: false, runEnd: false, score: { runs: seq, wickets: 0, legalBalls, target: null },
    bowledAt: new Date(at).toISOString(), ...over,
  };
}

describe("server clock", () => {
  it("trusts the sample with the shortest round trip", () => {
    const c = new ServerClock(() => 5000);
    c.addPong(10_000, 4000, 6000);   // rtt 2000, offset 5000
    c.addPong(10_090, 4990, 5010);   // rtt 20,   offset 5090
    expect(c.offset).toBe(5090);
    expect(c.now()).toBe(5000 + 5090);
  });
});

describe("the gate", () => {
  it("never releases early, keeps order, and releases exactly on time", () => {
    const t = fakeTime();
    const out: Array<{ n: number; time: number }> = [];
    const gate = new Gate<number>(t.now, (n) => out.push({ n, time: t.now() }), t.timers);
    gate.setDelay(28_000);
    for (let n = 1; n <= 40; n++) gate.push(BASE + n * 2500, n);   // all received at once, as after a long pause
    t.advance(28_000 + 40 * 2500 + 1000);
    expect(out.map((o) => o.n)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
    for (const o of out) expect(o.time).toBeGreaterThanOrEqual(BASE + o.n * 2500 + 28_000);
    for (const o of out) expect(o.time).toBeLessThanOrEqual(BASE + o.n * 2500 + 28_000);
  });

  it("with no delay passes everything at once, even a message stamped slightly in the future", () => {
    const t = fakeTime();
    const out: number[] = [];
    const gate = new Gate<number>(t.now, (n) => out.push(n), t.timers);
    gate.push(BASE + 500, 1);
    expect(out).toEqual([1]);
  });

  it("a smaller delay releases what is due now, in order; a bigger one holds only what comes next", () => {
    const t = fakeTime();
    const out: number[] = [];
    const gate = new Gate<number>(t.now, (n) => out.push(n), t.timers);
    gate.setDelay(30_000);
    for (let n = 1; n <= 6; n++) gate.push(BASE - 30_000 + n * 2500, n);   // all due within the next 15 s
    t.advance(7600);                                                    // balls 1 to 3 released
    expect(out).toEqual([1, 2, 3]);
    gate.setDelay(10_000);                                              // now 4, 5, 6 are all due
    expect(out).toEqual([1, 2, 3, 4, 5, 6]);
    gate.push(BASE + 8000, 7);                                          // at + 10 s is still in the future
    expect(out).toHaveLength(6);
    gate.setDelay(60_000);
    t.advance(59_000);
    expect(out).toHaveLength(6);
    t.advance(20_000);
    expect(out).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("a ball comes before its commentary even when the commentary arrives first", () => {
    const t = fakeTime();
    const out: string[] = [];
    const gate = new Gate<string>(t.now, (s) => out.push(s), t.timers);
    gate.setDelay(5000);
    gate.push(BASE, "commentary", 1);
    gate.push(BASE, "ball", 0);
    t.advance(6000);
    expect(out).toEqual(["ball", "commentary"]);
  });
});

describe("TV Sync", () => {
  it("reads over numbers the way people type them", () => {
    expect(parseOverLabel("11.2")).toBe("11.2");
    expect(parseOverLabel(" 11,2 ")).toBe("11.2");
    expect(parseOverLabel("11")).toBe("11.0");
    for (const bad of ["", "abc", "11.7", "111.2", "11.2.3", "-1.2", "11.22"]) expect(parseOverLabel(bad)).toBeNull();
  });

  const NOW = BASE + 600_000;
  const recent = [
    mkBall(31, NOW - 40_000), mkBall(32, NOW - 37_500), mkBall(33, NOW - 35_000), mkBall(34, NOW - 32_500, { overLabel: "5.4" }),
    mkBall(35, NOW - 30_000, { overLabel: "5.4", legal: false }), // a wide: the label repeats
    mkBall(36, NOW - 27_500, { overLabel: "5.5" }), mkBall(37, NOW - 25_000, { overLabel: "5.6" }),
  ];
  it("takes the sixth ball of an over as \"5.6\" or as the \"6.0\" a broadcast shows", () => {
    const balls = [mkBall(36, NOW - 27_500, { overLabel: "5.5" }), mkBall(37, NOW - 25_000, { overLabel: "5.6" })];
    for (const typed of ["5.6", "6", "6.0"]) expect(syncFromOver(typed, balls, NOW)).toEqual({ ok: true, delayMs: 25_000 });
  });

  it("finds the latest ball with that label and measures the delay from the server's time", () => {
    const r = syncFromOver("5.4", recent, NOW);
    expect(r).toEqual({ ok: true, delayMs: 30_000 });
  });
  it("refuses a wrong number, a future over and nonsense with one and the same message", () => {
    const messages = ["9.9", "19.1", "abc", "", "7.0"].map((t) => syncFromOver(t, recent, NOW));
    for (const m of messages) expect(m).toEqual({ ok: false, message: NO_MATCH_MESSAGE });
  });
  it("ignores the same label from earlier than 120 s ago and from another run", () => {
    const old = [mkBall(1, NOW - 200_000, { overLabel: "5.4" }), mkBall(2, NOW - 1000, { overLabel: "0.1" })];
    expect(syncFromOver("5.4", old, NOW).ok).toBe(false);
    const otherRun = [mkBall(1, NOW - 60_000, { overLabel: "5.4", runId: 1 }), mkBall(2, NOW - 1000, { overLabel: "0.1", runId: 2 })];
    expect(syncFromOver("5.4", otherRun, NOW).ok).toBe(false);
  });
  it("chip text, plus and minus one second, and the live-mode rule for predictions", () => {
    expect(chipLabel(0)).toBe("Live");
    expect(chipLabel(400)).toBe("Live");
    expect(chipLabel(28_000)).toBe("TV, 28 s behind");
    expect(nudge(28_000, 1)).toBe(29_000);
    expect(nudge(500, -1)).toBe(0);
    expect(predictionsAllowed(10_000)).toBe(true);
    expect(predictionsAllowed(10_001)).toBe(false);
  });
});

describe("the store keeps the live score out of sight", () => {
  const DELAY = 28_000;
  function feed(t: ReturnType<typeof fakeTime>, store: LiveStore, from: number, to: number) {
    // The server bowls a ball every 2.5 s; the phone receives it at once.
    for (let seq = from; seq <= to; seq++) {
      const at = BASE + seq * 2500;
      t.advance(Math.max(0, at - t.now()));
      store.receive(mkBall(seq, at));
      store.receive({ type: "commentary", ballSeq: seq, text: `line ${seq}`, at });
      store.receive({ type: "chat_batch", messages: [{ id: String(seq), userId: "u", name: "n", text: `chat ${seq}`, createdAt: new Date(at).toISOString() }], hidden: 0 });
    }
  }

  it("shows nothing newer than the delay: score, title, commentary and chat", () => {
    const t = fakeTime();
    const store = new LiveStore(new ServerClock(t.now), t.timers);
    store.setDelay(DELAY);
    const seenAt: Array<{ time: number; title: string | null; seq: number; line: string | undefined; chat: number }> = [];
    store.subscribe(() => {
      const s = store.state;
      seenAt.push({ time: t.now(), title: headline(s), seq: s.balls[s.balls.length - 1]?.seq ?? 0, line: s.commentary[s.balls[s.balls.length - 1]?.seq ?? 0], chat: s.chat.length });
    });
    feed(t, store, 1, 60);
    t.advance(DELAY + 3000);
    expect(seenAt.length).toBeGreaterThan(100);
    for (const e of seenAt) {
      if (e.seq === 0) continue;
      expect(e.time, `ball ${e.seq} shown at ${e.time}`).toBeGreaterThanOrEqual(BASE + e.seq * 2500 + DELAY);
    }
    const last = store.state;
    expect(last.balls).toHaveLength(60);
    expect(headline(last)).toBe("60/0 (10.0)");
    expect(last.chat).toHaveLength(60);
    expect(Object.keys(last.commentary)).toHaveLength(60);
  });

  it("a phone and the /tv page with the same delay show each wicket at the same moment", () => {
    const t = fakeTime();
    const phone = new LiveStore(new ServerClock(t.now), t.timers);
    const tv = new LiveStore(new ServerClock(t.now), t.timers);
    phone.setDelay(DELAY); tv.setDelay(DELAY);
    const wicketSeq = 8;
    const shown: Record<string, number> = {};
    for (const [name, s] of [["phone", phone], ["tv", tv]] as const) {
      s.subscribe(() => { if (s.state.balls.some((b) => b.wicket) && shown[name] === undefined) shown[name] = t.now(); });
    }
    for (let seq = 1; seq <= 12; seq++) {
      const at = BASE + seq * 2500;
      t.advance(Math.max(0, at - t.now()));
      const b = mkBall(seq, at, seq === wicketSeq ? { wicket: { kind: "bowled", out: "A" } } : {});
      phone.receive(b); tv.receive(b);
    }
    t.advance(DELAY + 1000);
    expect(shown.phone).toBe(BASE + wicketSeq * 2500 + DELAY);
    expect(shown.tv).toBe(shown.phone);
  });

  it("messages without a time are held for the whole delay, never shown early", () => {
    const t = fakeTime();
    const store = new LiveStore(new ServerClock(t.now), t.timers);
    store.setDelay(DELAY);
    store.receive({ type: "leaderboard", leaders: [] } as ServerMessage);
    t.advance(DELAY - 1);
    expect(store.state.leaders).toBeNull();
    t.advance(2);
    expect(store.state.leaders).toEqual([]);
  });

  it("TV Sync sets the delay from the over typed, refuses a wrong one and changes nothing", () => {
    const t = fakeTime();
    const store = new LiveStore(new ServerClock(t.now), t.timers);
    feed(t, store, 1, 20);
    const r = store.syncToTv("2.1");   // label 2.1 is seq 13, bowled (20 - 13) * 2.5 s ago
    expect(r).toEqual({ ok: true, delayMs: (20 - 13) * 2500 });
    expect(store.state.delayMs).toBe(17_500);
    const bad = store.syncToTv("19.4");
    expect(bad.ok).toBe(false);
    expect(store.state.delayMs).toBe(17_500);
    store.goLive();
    expect(store.state.delayMs).toBe(0);
  });
});

describe("catch-up strip", () => {
  const run = (n: number, wicketAt = 0) => Array.from({ length: n }, (_, i) => mkBall(i + 1, BASE + i * 2500, i + 1 === wicketAt ? { wicket: { kind: "bowled", out: "A" }, runsBat: 0 } : { runsBat: 2 }));

  it("says what was missed, or nothing for fewer than two balls", () => {
    expect(summarizeMissed(run(1))).toBeNull();
    expect(summarizeMissed(run(14, 5))?.text).toBe("You missed 14 balls: 26 runs, 1 wicket");
    expect(summarizeMissed(run(2))?.text).toBe("You missed 2 balls: 4 runs, 0 wickets");
  });
  it("collapses more than 30 balls to one row per over", () => {
    expect(collapseByOver(run(30))).toBeNull();
    const rows = collapseByOver(run(37, 7))!;
    expect(rows).toHaveLength(7);
    expect(rows[0]).toEqual({ innings: 1, over: 1, balls: 6, runs: 12, wickets: 0 });
    expect(rows[1]!.wickets).toBe(1);
    expect(rows.reduce((n, r) => n + r.balls, 0)).toBe(37);
  });
  it("the store shows the strip after a reconnect that replays balls, and not to a brand new fan", () => {
    const t = fakeTime(BASE + 1_000_000);
    const store = new LiveStore(new ServerClock(t.now), t.timers);
    const balls = run(30);
    for (const b of balls.slice(0, 10)) store.receive(b);
    expect(store.state.missed).toBeNull();
    store.receive({ type: "welcome", server: "s", seat: 0, seatKey: "k", latestSeq: 24, serverTime: t.now() });
    for (const b of balls.slice(10, 24)) store.receive(b);
    expect(store.state.missed?.text).toBe("You missed 14 balls: 28 runs, 0 wickets");
    store.dismissMissed();
    expect(store.state.missed).toBeNull();

    const fresh = new LiveStore(new ServerClock(t.now), t.timers);
    fresh.receive({ type: "welcome", server: "s", seat: 0, seatKey: "k", latestSeq: 24, serverTime: t.now() });
    for (const b of balls.slice(0, 24)) fresh.receive(b);
    expect(fresh.state.missed).toBeNull();
    expect(fresh.state.balls).toHaveLength(24);
  });
});
