import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";

const NAME = `${"0123456789abcdef".repeat(2)}.opus`;
const BYTES = Buffer.from("OggS-pretend-opus-bytes-0123456789");
let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "radio-"));
  writeFileSync(join(dir, NAME), BYTES);
  writeFileSync(join(dir, "secret.txt"), "no");
  app = await buildApp({ radioDir: dir });
});
afterAll(async () => { await app.close(); });

describe("radio audio route", () => {
  it("serves a clip without a login, cached for a year", async () => {
    const res = await app.inject({ method: "GET", url: `/audio/radio/${NAME}` });
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.equals(BYTES)).toBe(true);
    expect(res.headers["cache-control"]).toContain("max-age=31536000");
    expect(res.headers["content-type"]).toContain("audio/ogg");
    expect(res.headers["accept-ranges"]).toBe("bytes");
  });

  it("answers a range request so a phone can seek", async () => {
    const res = await app.inject({ method: "GET", url: `/audio/radio/${NAME}`, headers: { range: "bytes=5-9" } });
    expect(res.statusCode).toBe(206);
    expect(res.rawPayload.toString()).toBe(BYTES.subarray(5, 10).toString());
    expect(res.headers["content-range"]).toBe(`bytes 5-9/${BYTES.length}`);
    const bad = await app.inject({ method: "GET", url: `/audio/radio/${NAME}`, headers: { range: "bytes=999-1000" } });
    expect(bad.statusCode).toBe(416);
  });

  it("never lists the folder or serves anything but a 32-character clip name", async () => {
    for (const url of ["/audio/radio/", "/audio/radio", "/audio/radio/secret.txt", "/audio/radio/..%2Fsecret.txt", `/audio/radio/${NAME.toUpperCase()}`,
      "/audio/radio/short.opus", `/audio/radio/${"a".repeat(32)}.opus`, "/audio/"]) {
      const res = await app.inject({ method: "GET", url });
      expect([401, 404], url).toContain(res.statusCode);
      expect(res.rawPayload.toString(), url).not.toBe("no");
    }
  });
});
