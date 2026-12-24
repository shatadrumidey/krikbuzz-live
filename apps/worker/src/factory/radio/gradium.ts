import WebSocket from "ws";
import { z } from "zod";
import { SURNAME_LIST } from "./verify.js";
import type { ScriptLine } from "./script.js";

const API = "https://api.gradium.ai/api";
const TTS_URL = "wss://api.gradium.ai/api/speech/tts";
export const VOICES = { commentator: "4SZHfMpw-p46Ywgs", expert: "ShNU5dzYbQnT1B5z" } as const;
export const SAMPLE_RATE = 48_000;
export const STT_CREDITS_PER_SECOND = 2;
const TTS_TIMEOUT_MS = 60_000;
export const SHOW_TTS_TIMEOUT_MS = 170_000;
const STT_TIMEOUT_MS = 60_000;
const KEYWORD_BOOST = 3;
const TURN_PAUSE = '<break time="0.4s"/> ';

export class LimitError extends Error {}

const serverMessage = z.object({ type: z.string(), audio: z.string().optional(), message: z.string().optional() }).loose();

/** The key is read by the caller from the environment and goes only to api.gradium.ai. */
export async function synthesize(key: string, lines: ScriptLine[], timeoutMs = TTS_TIMEOUT_MS): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const ws = new WebSocket(TTS_URL, { headers: { "x-api-key": key } });
    const timer = setTimeout(() => { ws.terminate(); reject(new Error("text-to-speech timed out")); }, timeoutMs);
    const fail = (e: Error) => { clearTimeout(timer); ws.terminate(); reject(e); };
    ws.on("error", (e) => fail(e));
    ws.on("close", (code) => { if (code !== 1000 && code !== 1005) fail(new Error(`socket closed ${code}`)); });
    ws.on("open", () => ws.send(JSON.stringify({
      type: "setup", model_name: "full-duplex-tts", voice_id: VOICES.commentator, additional_voice_ids: [VOICES.expert], output_format: "pcm",
    })));
    ws.on("message", (raw) => {
      const parsed = serverMessage.safeParse(JSON.parse(raw.toString()));
      if (!parsed.success) return fail(new Error("unreadable message from Gradium"));
      const m = parsed.data;
      if (m.type === "ready") {
        // A short pause when the speaker changes, so the second voice does not start on top of the first one's last words.
        lines.forEach((l, i) => ws.send(JSON.stringify({ type: "text", text: (i > 0 && lines[i - 1]!.speaker !== l.speaker ? TURN_PAUSE : "") + l.text, speaker_id: l.speaker })));
        ws.send(JSON.stringify({ type: "end_of_stream" }));
      } else if (m.type === "audio" && m.audio) chunks.push(Buffer.from(m.audio, "base64"));
      else if (m.type === "error") fail(/limit|quota|too many|429|credit/i.test(m.message ?? "") ? new LimitError(m.message) : new Error(m.message ?? "Gradium error"));
      else if (m.type === "end_of_stream") { clearTimeout(timer); ws.close(1000); resolve(Buffer.concat(chunks)); }
    });
  });
}

export function wavFromPcm(pcm: Buffer): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(SAMPLE_RATE, 24); h.writeUInt32LE(SAMPLE_RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

export const pcmSeconds = (pcm: Buffer) => pcm.length / (SAMPLE_RATE * 2);

const sttLine = z.object({ type: z.string(), text: z.string().optional() }).loose();

/** Speech-to-text of the finished audio. The surnames of both squads are boosted so names are spelt as written. */
export async function transcribe(key: string, pcm: Buffer): Promise<string> {
  const config = { language: "en", keywords: { words: SURNAME_LIST.flatMap((n) => [n, n[0]!.toUpperCase() + n.slice(1)]), boost: KEYWORD_BOOST } };
  const res = await fetch(`${API}/speech/asr?json_config=${encodeURIComponent(JSON.stringify(config))}`, {
    method: "POST", headers: { "x-api-key": key, "content-type": "audio/wav" }, body: new Uint8Array(wavFromPcm(pcm)), signal: AbortSignal.timeout(STT_TIMEOUT_MS),
  });
  if (res.status === 429) throw new LimitError("speech-to-text rate limit");
  if (!res.ok) throw new Error(`speech-to-text ${res.status}`);
  const parts: string[] = [];
  for (const line of (await res.text()).split("\n")) {
    if (!line.trim()) continue;
    const m = sttLine.safeParse(JSON.parse(line));
    if (m.success && m.data.type === "text" && m.data.text) parts.push(m.data.text);
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

const credits = z.object({ remaining_credits: z.number(), allocated_credits: z.number() }).loose();
export async function remainingCredits(key: string): Promise<{ remaining: number; allocated: number }> {
  const res = await fetch(`${API}/usages/credits`, { headers: { "x-api-key": key }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`credits ${res.status}`);
  const j = credits.parse(await res.json());
  return { remaining: j.remaining_credits, allocated: j.allocated_credits };
}
