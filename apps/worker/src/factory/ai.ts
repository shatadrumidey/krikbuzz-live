import type { ZodType } from "zod";
import { type Provider, type QuotaStore, askJson } from "@krikbuzz/ai";

export const FACTORY_TIMEOUT_MS = 30_000;

/** One AI call that returns checked JSON or null. Offline work, so the timeout is long. */
export type Ask = <T>(system: string, user: string, schema: ZodType<T>) => Promise<T | null>;

export function makeAsk(providers: Provider[], quota: QuotaStore, purpose: string): Ask {
  return async (system, user, schema) => {
    const r = await askJson({ providers, quota, purpose, system, user, schema, timeoutMs: FACTORY_TIMEOUT_MS });
    return r ? r.value : null;
  };
}

export const STOP_AFTER_EMPTY_ANSWERS = 3;
