import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { SAMPLE_RATE } from "./gradium.js";

const BITRATE = "32k";
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";

export const AUDIO_DIR = process.env.RADIO_DIR || new URL("../../../../../audio/radio/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

/** Mono Opus at about 32 kbps. The name is 32 random characters, so nobody can guess a clip they were not sent. */
export function toOpus(pcm: Buffer, dir = AUDIO_DIR): Promise<string> {
  mkdirSync(dir, { recursive: true });
  const name = `${randomBytes(16).toString("hex")}.opus`;
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG, ["-y", "-loglevel", "error", "-f", "s16le", "-ar", String(SAMPLE_RATE), "-ac", "1", "-i", "pipe:0", "-c:a", "libopus", "-b:a", BITRATE, "-ac", "1", join(dir, name)]);
    let err = "";
    p.stderr.on("data", (d: Buffer) => { err += d.toString(); });
    p.on("error", (e) => reject(new Error(`ffmpeg could not start: ${e.message}`)));
    p.on("close", (code) => (code === 0 ? resolve(name) : reject(new Error(`ffmpeg failed: ${err.slice(0, 300)}`))));
    p.stdin.end(pcm);
  });
}

export function ffmpegAvailable(): Promise<boolean> {
  return new Promise((resolve) => {
    const p = spawn(FFMPEG, ["-hide_banner", "-encoders"]);
    let out = "";
    p.stdout.on("data", (d: Buffer) => { out += d.toString(); });
    p.on("error", () => resolve(false));
    p.on("close", () => resolve(out.includes("libopus")));
  });
}
