import { describe, expect, it } from "vitest";
import { BUCKETS, bucketOf, pointsFor, signupBody } from "./index.js";

describe("points", () => {
  it("scores all nine guess and result pairs", () => {
    const expected: Record<string, number> = {
      "0-5|0-5": 10, "0-5|6-10": 3, "0-5|11+": 0,
      "6-10|0-5": 3, "6-10|6-10": 10, "6-10|11+": 3,
      "11+|0-5": 0, "11+|6-10": 3, "11+|11+": 10,
    };
    for (const g of BUCKETS) for (const a of BUCKETS) {
      expect(pointsFor(g, a)).toBe(expected[`${g}|${a}`]);
    }
  });
  it("buckets runs", () => {
    expect([0, 5, 6, 10, 11, 30].map(bucketOf)).toEqual(["0-5", "0-5", "6-10", "6-10", "11+", "11+"]);
  });
});

describe("signup body", () => {
  it("drops an extra role field so the server alone decides the role", () => {
    const r = signupBody.parse({ email: "a@b.co", password: "12345678", name: "A", role: "admin" });
    expect("role" in r).toBe(false);
  });
});
