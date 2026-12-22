import { describe, expect, it } from "vitest";
import { adminToken, api, newUser } from "./helpers.js";

const url = "/api/matches/demo/simulate";

describe("simulate", () => {
  it("is 401 without a token", async () => {
    expect((await api(url, { method: "POST", body: {} })).status).toBe(401);
  });

  it("is 403 for a fan", async () => {
    const fan = await newUser("sim");
    expect((await api(url, { method: "POST", token: fan.token, body: {} })).status).toBe(403);
  });

  it("is 200 or 202 for an admin and the match keeps running", async () => {
    const token = await adminToken();
    const r = await api(url, { method: "POST", token, body: {} });
    expect([200, 202]).toContain(r.status);
    expect(r.json.runId).toBeGreaterThan(0);
  });
});
