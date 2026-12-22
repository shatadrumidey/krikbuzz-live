import { describe, expect, it } from "vitest";
import { TARGET_URL } from "./env.js";

describe("health", () => {
  it("returns status ok", async () => {
    const res = await fetch(`${TARGET_URL}/api/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });
});
