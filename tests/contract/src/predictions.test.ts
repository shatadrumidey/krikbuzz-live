import { describe, expect, it } from "vitest";
import {
  api, getBalls, newUser, nextOver, runsInOver, sleep, waitForEarlyOver,
} from "./helpers.js";

describe("predictions", () => {
  it("accepts the next over, then locks rules in", async () => {
    const fan = await newUser("pred");
    const b = await waitForEarlyOver();
    const next = nextOver(b);
    const url = "/api/matches/demo/predictions";

    const ok = await api(url, { token: fan.token, body: { ...next, bucket: "6-10" } });
    expect(ok.status).toBe(201);
    expect(ok.json.prediction.bucket).toBe("6-10");

    const dup = await api(url, { token: fan.token, body: { ...next, bucket: "0-5" } });
    expect(dup.status).toBe(409);

    const current = await api(url, { token: fan.token, body: { innings: b.innings, over: b.over, bucket: "0-5" } });
    expect(current.status).toBe(409);

    const bad = await api(url, { token: fan.token, body: { ...next, bucket: "7-9" } });
    expect(bad.status).toBe(400);

    const far = await api(url, { token: fan.token, body: { innings: b.innings, over: b.over + 3, bucket: "0-5" } });
    expect(far.status).toBe(409);

    const mine = await api(`${url}/me`, { token: fan.token });
    expect(mine.status).toBe(200);
    expect(mine.json.predictions.length).toBe(1);
  });

  it("scores 10 or 3 or 0 after the over, from the balls", async () => {
    const fan = await newUser("score");
    const b = await waitForEarlyOver();
    const next = nextOver(b);
    const guess = "6-10";
    const r = await api("/api/matches/demo/predictions", { token: fan.token, body: { ...next, bucket: guess } });
    expect(r.status).toBe(201);

    // The predicted over starts within ~15 s and lasts about 15 s. Wait for it to end and be scored.
    const deadline = Date.now() + 70_000;
    let points: number | null = null;
    while (Date.now() < deadline && points === null) {
      await sleep(2000);
      const mine = await api("/api/matches/demo/predictions/me", { token: fan.token });
      points = mine.json.predictions[0]?.points ?? null;
    }
    expect(points).not.toBeNull();
    const balls = await getBalls(Math.max(0, b.seq - 2));
    const runs = runsInOver(balls, b.runId, next.innings, next.over);
    const bucket = runs <= 5 ? "0-5" : runs <= 10 ? "6-10" : "11+";
    const expected = bucket === guess ? 10 : bucket === "0-5" || bucket === "11+" ? 3 : 0;
    expect(points).toBe(expected);

    const lb = await api("/api/matches/demo/leaderboard");
    expect(lb.status).toBe(200);
    expect(Array.isArray(lb.json.leaders)).toBe(true);
  }, 120_000);
});
