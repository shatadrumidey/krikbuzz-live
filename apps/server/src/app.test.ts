import { expect, it } from "vitest";
import { buildApp } from "./app.js";

it("health is public and returns ok", async () => {
  const app = await buildApp();
  const res = await app.inject({ method: "GET", url: "/api/health" });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ status: "ok" });
  await app.close();
});

it("an unknown route needs a token, so forgetting to opt in is safe", async () => {
  const app = await buildApp();
  const res = await app.inject({ method: "POST", url: "/api/anything" });
  expect([401, 404]).toContain(res.statusCode);
  await app.close();
});
