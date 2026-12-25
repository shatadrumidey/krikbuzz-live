import { describe, expect, it } from "vitest";
import { productionProblems } from "./config.js";

const good = { NODE_ENV: "production", JWT_SECRET: "k3Jd9sLq0Zp7TnVx2WmB5RcYhA8uEfG1", ADMIN_EMAIL: "admin@krikbuzz.example", ADMIN_PASSWORD: "p8Xv2Qm9LrTz4Ws7" };

describe("start-up check for production secrets", () => {
  it("accepts real secrets", () => {
    expect(productionProblems(good)).toEqual([]);
  });

  it("does nothing outside production, so local work keeps its defaults", () => {
    expect(productionProblems({})).toEqual([]);
    expect(productionProblems({ NODE_ENV: "development", JWT_SECRET: "change-me" })).toEqual([]);
  });

  it("refuses a missing, short or placeholder secret", () => {
    expect(productionProblems({ ...good, JWT_SECRET: undefined })).toHaveLength(1);
    expect(productionProblems({ ...good, JWT_SECRET: "short" })).toHaveLength(1);
    expect(productionProblems({ ...good, JWT_SECRET: "change-me-to-a-long-random-string" })).toHaveLength(1);
    expect(productionProblems({ ...good, JWT_SECRET: "dev-only-secret-change-me-and-make-it-long" })).toHaveLength(1);
  });

  it("refuses a missing or placeholder admin login", () => {
    expect(productionProblems({ ...good, ADMIN_PASSWORD: "change-me" })).toHaveLength(1);
    expect(productionProblems({ ...good, ADMIN_PASSWORD: undefined })).toHaveLength(1);
    expect(productionProblems({ ...good, ADMIN_EMAIL: "" })).toHaveLength(1);
  });

  it("lists every problem at once", () => {
    expect(productionProblems({ NODE_ENV: "production" })).toHaveLength(3);
  });
});
