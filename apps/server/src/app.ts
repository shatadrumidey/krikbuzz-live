import compress from "@fastify/compress";
import cors from "@fastify/cors";
import Fastify from "fastify";

export async function buildApp() {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "info", redact: ["req.headers.authorization"] } });
  await app.register(cors, { origin: true });
  await app.register(compress);
  app.get("/api/health", async () => ({ status: "ok" }));
  return app;
}
