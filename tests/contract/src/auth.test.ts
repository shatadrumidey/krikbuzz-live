import { describe, expect, it } from "vitest";
import { api, newUser, uniqueEmail } from "./helpers.js";

describe("auth", () => {
  it("sign-up returns a token and a fan user", async () => {
    const email = uniqueEmail("signup");
    const r = await api("/api/auth/signup", { body: { email, password: "Contract-pass-123", name: "Asha" } });
    expect(r.status).toBe(201);
    expect(typeof r.json.token).toBe("string");
    expect(r.json.user).toMatchObject({ email, name: "Asha", role: "fan" });
    expect(r.json.user.id).toBeTruthy();
    expect(JSON.stringify(r.json)).not.toMatch(/password/i);
  });

  it("rejects a duplicate email with 409", async () => {
    const u = await newUser("dup");
    const r = await api("/api/auth/signup", { body: { email: u.email, password: "Contract-pass-123", name: "Again" } });
    expect(r.status).toBe(409);
  });

  it("rejects a malformed body with 400", async () => {
    const r = await api("/api/auth/signup", { body: { email: "not-an-email", password: "x" } });
    expect(r.status).toBe(400);
  });

  it("logs in with the right password and refuses a wrong one", async () => {
    const u = await newUser("login");
    const ok = await api("/api/auth/login", { body: { email: u.email, password: u.password } });
    expect(ok.status).toBe(200);
    expect(ok.json.user.email).toBe(u.email);
    const bad = await api("/api/auth/login", { body: { email: u.email, password: "wrong-password-1" } });
    expect(bad.status).toBe(401);
    const unknown = await api("/api/auth/login", { body: { email: uniqueEmail("ghost"), password: "wrong-password-1" } });
    expect(unknown.status).toBe(401);
    expect(unknown.json).toEqual(bad.json);
  });

  it("ignores a role in the sign-up body", async () => {
    const email = uniqueEmail("sneaky");
    const r = await api("/api/auth/signup", {
      body: { email, password: "Contract-pass-123", name: "Sneaky", role: "admin" },
    });
    expect(r.status).toBe(201);
    expect(r.json.user.role).toBe("fan");
  });

  it("protected routes give 401 with no token and with a bad token", async () => {
    const body = { innings: 1, over: 2, bucket: "0-5" };
    expect((await api("/api/matches/demo/predictions", { body })).status).toBe(401);
    expect((await api("/api/matches/demo/chat", { body: { text: "hello" } })).status).toBe(401);
    expect((await api("/api/matches/demo/ask", { body: { question: "who is the top scorer?" } })).status).toBe(401);
    expect((await api("/api/matches/demo/predictions", { body, token: "not.a.token" })).status).toBe(401);
  });
});
