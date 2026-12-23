import compress from "@fastify/compress";
import cors from "@fastify/cors";
import Fastify from "fastify";
import { guard } from "./auth/guard.js";
import { HttpError } from "./lib/errors.js";
import { authRoutes } from "./routes/auth.js";
import { matchRoutes } from "./routes/matches.js";
import type { Live } from "./realtime/live.js";

export async function buildApp(opts: { live?: Live } = {}) {
  const app = Fastify({
    trustProxy: true,
    logger: { level: process.env.LOG_LEVEL ?? "info", redact: ["req.headers.authorization"] },
  });
  await app.register(cors, { origin: true });
  await app.register(compress);
  app.addHook("onRequest", guard);

  app.setErrorHandler((err: unknown, _req, reply) => {
    if (err instanceof HttpError) {
      for (const [k, v] of Object.entries(err.headers)) reply.header(k, v);
      return reply.code(err.status).send({ error: { code: err.code, message: err.message } });
    }
    const e = err as { statusCode?: number; message?: string };
    if (e.statusCode && e.statusCode < 500) {
      return reply.code(e.statusCode).send({ error: { code: "bad_request", message: "That request could not be read." } });
    }
    reply.log.error(err);
    return reply.code(500).send({ error: { code: "internal", message: "Something went wrong on our side. Try again." } });
  });
  app.setNotFoundHandler((_req, reply) =>
    reply.code(404).send({ error: { code: "not_found", message: "Not found." } }));

  app.get("/api/health", { config: { public: true } }, async () => ({ status: "ok" }));
  await app.register(authRoutes);
  if (opts.live) await app.register(matchRoutes, { live: opts.live });
  return app;
}
