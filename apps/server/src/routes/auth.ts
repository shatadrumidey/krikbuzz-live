import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { loginBody, signupBody } from "@krikbuzz/shared";
import { hashPassword, verifyPassword } from "../auth/passwords.js";
import { signToken } from "../auth/tokens.js";
import { toUser } from "../auth/users.js";
import { db } from "../db/client.js";
import { users } from "../db/schema.js";
import { HttpError, bad } from "../lib/errors.js";
import { clear, hit, peek } from "../lib/ratelimit.js";

const SIGNUPS_PER_IP_PER_MINUTE = 100;
const FAILED_LOGINS_PER_EMAIL = 10;
const FAILED_LOGIN_WINDOW_SEC = 15 * 60;

export async function authRoutes(app: FastifyInstance) {
  app.post("/api/auth/signup", { config: { public: true } }, async (req, reply) => {
    const parsed = signupBody.safeParse(req.body);
    if (!parsed.success) throw bad("Enter a valid email, a password of at least 8 characters and your name.");
    const ip = await hit(`rl:signup:${req.ip}`, 60);
    if (ip.count > SIGNUPS_PER_IP_PER_MINUTE) {
      throw new HttpError(429, "rate_limited", "Too many sign-ups. Try again in a minute.", { "retry-after": String(ip.retryAfter) });
    }
    const { email, password, name } = parsed.data;
    const passwordHash = await hashPassword(password);
    const rows = await db.insert(users)
      .values({ email: email.toLowerCase(), passwordHash, name, role: "fan" })
      .onConflictDoNothing({ target: users.email })
      .returning();
    const row = rows[0];
    if (!row) throw new HttpError(409, "email_taken", "That email already has an account. Log in instead.");
    return reply.code(201).send({ token: await signToken(row.id), user: toUser(row) });
  });

  app.post("/api/auth/login", { config: { public: true } }, async (req) => {
    const parsed = loginBody.safeParse(req.body);
    if (!parsed.success) throw bad("Enter your email and password.");
    const email = parsed.data.email.toLowerCase();
    const key = `rl:login:${email}`;
    const failed = await peek(key);
    if (failed.count >= FAILED_LOGINS_PER_EMAIL) {
      throw new HttpError(429, "rate_limited", "Too many failed attempts. Try again later.", { "retry-after": String(failed.retryAfter) });
    }
    const [row] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    const ok = await verifyPassword(row?.passwordHash ?? null, parsed.data.password);
    if (!ok || !row) {
      await hit(key, FAILED_LOGIN_WINDOW_SEC);
      throw new HttpError(401, "invalid_credentials", "Email or password is wrong.");
    }
    await clear(key);
    return { token: await signToken(row.id), user: toUser(row) };
  });
}
