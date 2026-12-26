import { fileURLToPath } from "node:url";
import compress from "@fastify/compress";
import cors from "@fastify/cors";
import Fastify from "fastify";
import secureJSON from "secure-json-parse";
import { guard } from "./auth/guard.js";
import { db, sql } from "./db/client.js";
import { HttpError } from "./lib/errors.js";
import type { Live } from "./realtime/live.js";
import { audioRoutes } from "./routes/audio.js";
import { authRoutes } from "./routes/auth.js";
import { askRoutes } from "./routes/ask.js";
import { chatRoutes } from "./routes/chat.js";
import { matchRoutes } from "./routes/matches.js";
import { predictionRoutes } from "./routes/predictions.js";
import { pushRoutes } from "./routes/push.js";
import { simulateRoutes } from "./routes/simulate.js";

const RADIO_DIR = process.env.RADIO_DIR || fileURLToPath(new URL("../../../audio/radio/", import.meta.url));

export async function buildApp(opts: { live?: Live; radioDir?: string } = {}) {
  const app = Fastify({
    trustProxy: true,
    logger: { level: process.env.LOG_LEVEL ?? "info", redact: ["req.headers.authorization"] },
  });
  await app.register(cors, { origin: true });
  await app.register(compress);
  app.addHook("onRequest", guard);

  // An empty JSON body is fine ({}), and __proto__ keys are stripped.
  app.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => {
    if (!body) return done(null, {});
    try {
      done(null, secureJSON.parse(body as string, { protoAction: "remove", constructorAction: "remove" }));
    } catch {
      done(Object.assign(new Error("Invalid JSON"), { statusCode: 400 }), undefined);
    }
  });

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
  await app.register(audioRoutes, { dir: opts.radioDir ?? RADIO_DIR });
  if (opts.live) {
    await app.register(matchRoutes, { live: opts.live });
    await app.register(simulateRoutes, { db });
    await app.register(chatRoutes, { sql, live: opts.live });
    await app.register(askRoutes, { sql, live: opts.live });
    await app.register(predictionRoutes, { sql, matchIds: [...opts.live.feeds.keys()] });
    await app.register(pushRoutes, { sql, matchIds: [...opts.live.feeds.keys()], publicKey: process.env.VAPID_PUBLIC_KEY || null });
  }
  return app;
}
