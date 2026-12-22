import { eq } from "drizzle-orm";
import type { User } from "@krikbuzz/shared";
import { ADMIN_EMAIL, ADMIN_PASSWORD } from "../config.js";
import { db } from "../db/client.js";
import { users } from "../db/schema.js";
import { hashPassword } from "./passwords.js";

export const toUser = (r: typeof users.$inferSelect): User => ({ id: r.id, email: r.email, name: r.name, role: r.role });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadUser(id: string): Promise<User | null> {
  if (!UUID.test(id)) return null;
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row ? toUser(row) : null;
}

/** The admin account comes from settings only; sign-up can never create one. */
export async function ensureAdmin(log: { info: (m: string) => void }): Promise<void> {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
  const passwordHash = await hashPassword(ADMIN_PASSWORD);
  const email = ADMIN_EMAIL.toLowerCase();
  await db.insert(users).values({ email, passwordHash, name: "Admin", role: "admin" })
    .onConflictDoUpdate({ target: users.email, set: { passwordHash, role: "admin" } });
  log.info("admin account ready");
}
