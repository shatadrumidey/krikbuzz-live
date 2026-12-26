import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import { sessionSchema, type Session } from "./api.js";

const SESSION_KEY = "krikbuzz-session";
const PREFS_KEY = "krikbuzz-preferences";
export const TV_KEY = "krikbuzz-tv-delay";

function read<T>(key: string, schema: z.ZodType<T>): T | null {
  try {
    const parsed = schema.safeParse(JSON.parse(localStorage.getItem(key) ?? "null"));
    return parsed.success ? parsed.data : null;
  } catch { return null; }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* private mode: the choice lasts until the page closes */ }
}

export function useSession() {
  const [session, setSession] = useState<Session | null>(() => read(SESSION_KEY, sessionSchema));
  const save = useCallback((next: Session | null) => { write(SESSION_KEY, next); setSession(next); }, []);
  return [session, save] as const;
}

const prefsSchema = z.object({ announce: z.boolean(), reduce: z.boolean(), silent: z.boolean() });
export type Prefs = z.infer<typeof prefsSchema>;

export function usePrefs() {
  const [prefs, setPrefs] = useState<Prefs>(() => read(PREFS_KEY, prefsSchema) ?? { announce: false, reduce: false, silent: false });
  useEffect(() => { write(PREFS_KEY, prefs); }, [prefs]);
  return [prefs, setPrefs] as const;
}

export const readTvDelayMs = () => (read(TV_KEY, z.number().min(0)) ?? 0) * 1000;
export const writeTvDelayMs = (ms: number) => write(TV_KEY, Math.round(ms / 1000));
