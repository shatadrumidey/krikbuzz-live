import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./passwords.js";
import { signToken, verifyToken } from "./tokens.js";

describe("passwords", () => {
  it("stores argon2id and verifies", async () => {
    const h = await hashPassword("correct horse battery");
    expect(h.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(h, "correct horse battery")).toBe(true);
    expect(await verifyPassword(h, "wrong")).toBe(false);
  });
  it("still does the work for an unknown user", async () => {
    expect(await verifyPassword(null, "anything")).toBe(false);
  });
});

describe("tokens", () => {
  it("round-trips the user id and rejects tampering", async () => {
    const t = await signToken("11111111-1111-1111-1111-111111111111");
    expect(await verifyToken(t)).toBe("11111111-1111-1111-1111-111111111111");
    expect(await verifyToken(t.slice(0, -2) + "xx")).toBeNull();
    expect(await verifyToken("garbage")).toBeNull();
  });
});
