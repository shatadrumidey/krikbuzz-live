import type { FastifyReply, FastifyRequest } from "fastify";
import type { User } from "@krikbuzz/shared";
import { forbidden, unauthorized } from "../lib/errors.js";
import { verifyToken } from "./tokens.js";
import { loadUser } from "./users.js";

declare module "fastify" {
  interface FastifyRequest { user?: User }
  interface FastifyContextConfig { public?: boolean; admin?: boolean }
}

export async function authenticate(req: FastifyRequest): Promise<User | null> {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return null;
  const id = await verifyToken(header.slice(7).trim());
  return id ? loadUser(id) : null;
}

/** Every route needs a signed-in user unless it opts out with config.public. */
export async function guard(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const config = req.routeOptions.config;
  if (config.public) {
    req.user = (await authenticate(req)) ?? undefined;
    return;
  }
  const user = await authenticate(req);
  if (!user) throw unauthorized();
  req.user = user;
  if (config.admin && user.role !== "admin") throw forbidden();
}
