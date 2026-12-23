import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { users } from "@krikbuzz/db";
import { db, sql } from "../src/db/client.js";
import { signToken } from "../src/auth/tokens.js";

// Usage: pnpm crowd:users [--count 1000] [--out ../../crowd/users.json]
// Writes test fans straight to the database with a password nobody can use, and signs 24 h tokens.
// This keeps Argon2 out of the load test. Run it on the machine that holds the database.
const arg = (name: string, fallback: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1]! : fallback; };
const COUNT = Number(arg("count", "1000"));
const OUT = arg("out", fileURLToPath(new URL("../../../crowd/users.json", import.meta.url)));
const TAG = `crowd-${randomUUID().slice(0, 6)}`;
const NO_LOGIN = "$argon2id$disabled$crowd-test-user";

const rows = await db.insert(users).values(
  Array.from({ length: COUNT }, (_, i) => ({ email: `${TAG}-${i}@crowd.test`, passwordHash: NO_LOGIN, name: `Crowd ${i}`, role: "fan" as const })),
).returning({ id: users.id });
const tokens = await Promise.all(rows.map((r) => signToken(r.id)));
writeFileSync(OUT, JSON.stringify({ madeAt: new Date().toISOString(), tokens }));
console.log(`Wrote ${tokens.length} test fans and tokens to ${OUT}. Tokens last 24 hours. Remove the users later with: delete from users where email like '%@crowd.test'`);
await sql.end();
