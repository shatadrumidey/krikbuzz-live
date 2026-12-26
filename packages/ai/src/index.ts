import type { ZodType } from "zod";

/** Free-tier models only. Confirm the ids on your own account page before adding a key. */
export const GROQ_MODEL = "openai/gpt-oss-20b";
/** A stronger model for writing lines ahead of time. It has its own daily allowance on the same key. */
export const GROQ_WRITER = { model: "openai/gpt-oss-120b", temperature: 0.8 };
export const GEMINI_MODEL = "gemini-2.5-flash-lite";
export const DEFAULT_TIMEOUT_MS = 1500;
export const FAILURES_BEFORE_PAUSE = 5;
export const PAUSE_MS = 60_000;

export type Provider = {
  name: "groq" | "gemini";
  model: string;
  dailyLimit: number;
  send: (system: string, user: string, signal: AbortSignal) => Promise<string>;
};

/** Counts calls per model per day. Returns false when today's free calls are used up. */
export interface QuotaStore {
  tryTake(day: string, provider: string, model: string, purpose: string, limit: number): Promise<boolean>;
}

export type Env = { GROQ_API_KEY?: string; GEMINI_API_KEY?: string };

export function configuredProviders(env: Env, fetchFn: typeof fetch = fetch, groq = { model: GROQ_MODEL, temperature: 0 }): Provider[] {
  const out: Provider[] = [];
  if (env.GROQ_API_KEY) {
    out.push({
      name: "groq", model: groq.model, dailyLimit: 90,
      async send(system, user, signal) {
        const res = await fetchFn("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST", signal,
          headers: { "content-type": "application/json", authorization: `Bearer ${env.GROQ_API_KEY}` },
          body: JSON.stringify({
            model: groq.model, temperature: groq.temperature, reasoning_effort: "low", response_format: { type: "json_object" },
            messages: [{ role: "system", content: system }, { role: "user", content: user }],
          }),
        });
        if (!res.ok) throw new Error(`groq ${res.status}`);
        const j = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        return j.choices?.[0]?.message?.content ?? "";
      },
    });
  }
  if (env.GEMINI_API_KEY) {
    out.push({
      name: "gemini", model: GEMINI_MODEL, dailyLimit: 450,
      async send(system, user, signal) {
        const res = await fetchFn(
          `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
          {
            method: "POST", signal,
            headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY! },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: system }] },
              contents: [{ role: "user", parts: [{ text: user }] }],
              generationConfig: { temperature: 0, responseMimeType: "application/json" },
            }),
          },
        );
        if (!res.ok) throw new Error(`gemini ${res.status}`);
        const j = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
        return j.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      },
    });
  }
  return out;
}

const failures = new Map<string, { count: number; pausedUntil: number }>();

function parseJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("no JSON in reply");
  return JSON.parse(text.slice(start, end + 1));
}

/**
 * Ask for strict JSON. Tries providers in order, skips one whose daily quota or pause says no.
 * Returns null when nothing answered in time, so callers always have a rule-based fallback.
 */
export async function askJson<T>(opts: {
  providers: Provider[]; quota: QuotaStore; purpose: string; system: string; user: string;
  schema: ZodType<T>; timeoutMs?: number; now?: () => number;
}): Promise<{ value: T; provider: string } | null> {
  const now = opts.now ?? Date.now;
  const day = new Date(now()).toISOString().slice(0, 10);
  for (const p of opts.providers) {
    const state = failures.get(p.name) ?? { count: 0, pausedUntil: 0 };
    if (state.pausedUntil > now()) continue;
    if (!(await opts.quota.tryTake(day, p.name, p.model, opts.purpose, p.dailyLimit).catch(() => false))) continue;
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new Error("timed out")); }, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    });
    try {
      const reply = await Promise.race([p.send(opts.system, opts.user, controller.signal), timeout]);
      const value = opts.schema.parse(parseJson(reply));
      failures.set(p.name, { count: 0, pausedUntil: 0 });
      return { value, provider: p.name };
    } catch {
      const count = state.count + 1;
      failures.set(p.name, { count, pausedUntil: count >= FAILURES_BEFORE_PAUSE ? now() + PAUSE_MS : 0 });
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

export function resetAiFailuresForTest(): void {
  failures.clear();
}
