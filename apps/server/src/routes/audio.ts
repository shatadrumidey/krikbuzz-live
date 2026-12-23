import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { notFound } from "../lib/errors.js";

const CLIP_NAME = /^[a-f0-9]{32}\.opus$/;
const ONE_YEAR_SECONDS = 31_536_000;

/** The folder is never listed and only a name of exactly this shape is served, so a clip cannot be found without its link. */
export async function audioRoutes(app: FastifyInstance, opts: { dir: string }) {
  app.get<{ Params: { file: string } }>("/audio/radio/:file", { config: { public: true } }, async (req, reply) => {
    const { file } = req.params;
    if (!CLIP_NAME.test(file)) throw notFound("No such clip.");
    const path = join(opts.dir, file);
    const info = await stat(path).catch(() => null);
    if (!info?.isFile()) throw notFound("No such clip.");

    reply.header("content-type", "audio/ogg; codecs=opus")
      .header("cache-control", `public, max-age=${ONE_YEAR_SECONDS}, immutable`)
      .header("x-content-type-options", "nosniff")
      .header("accept-ranges", "bytes");

    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    if (range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : Math.max(0, info.size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), info.size - 1) : info.size - 1;
      if (start > end || start >= info.size) return reply.code(416).header("content-range", `bytes */${info.size}`).send();
      return reply.code(206).header("content-range", `bytes ${start}-${end}/${info.size}`).header("content-length", end - start + 1)
        .send(createReadStream(path, { start, end }));
    }
    return reply.header("content-length", info.size).send(createReadStream(path));
  });
}
