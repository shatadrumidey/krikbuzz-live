import type { Ball } from "@krikbuzz/shared";

/** SPEC section 8: an over label only matches a ball from the last 120 s of the current run. */
export const MATCH_WINDOW_MS = 120_000;
export const LIVE_MODE_LIMIT_MS = 10_000;
export const MAX_DELAY_MS = 180_000;
export const STEP_MS = 1000;
export const NO_MATCH_MESSAGE = "We could not match that over. Check the number and try again.";
export const NEEDS_LIVE_MESSAGE = "Predictions need live mode";

/** "11.2", "11,2", " 11 . 2 " and "11" (meaning 11.0) become "11.2" or "11.0". Anything else is null. */
export function parseOverLabel(text: string): string | null {
  const m = /^\s*(\d{1,2})\s*(?:[.,]\s*([0-6]))?\s*$/.exec(text);
  if (!m) return null;
  return `${Number(m[1])}.${m[2] ?? "0"}`;
}

/** The sixth ball is "5.6" in the data, and a broadcast shows the same moment as "6.0". */
function names(label: string): string[] {
  const [over, ball] = label.split(".").map(Number) as [number, number];
  return ball === 0 && over > 0 ? [label, `${over - 1}.6`] : [label];
}

export type TvBall = Pick<Ball, "runId" | "overLabel" | "bowledAt">;
export type SyncResult = { ok: true; delayMs: number } | { ok: false; message: string };

/**
 * Finds the latest ball of the current run with that label inside the last 120 s and measures how far behind it is.
 * The answer for an over that has not been bowled is the same as for a typing mistake, so it reveals nothing.
 */
export function syncFromOver(text: string, balls: ReadonlyArray<TvBall>, serverNow: number): SyncResult {
  const label = parseOverLabel(text);
  const newest = balls[balls.length - 1];
  if (!label || !newest) return { ok: false, message: NO_MATCH_MESSAGE };
  for (let i = balls.length - 1; i >= 0; i--) {
    const b = balls[i]!;
    if (b.runId !== newest.runId) break;
    const at = Date.parse(b.bowledAt);
    if (serverNow - at > MATCH_WINDOW_MS) break;
    if (names(label).includes(b.overLabel) && at <= serverNow) return { ok: true, delayMs: clampDelay(serverNow - at) };
  }
  return { ok: false, message: NO_MATCH_MESSAGE };
}

export const clampDelay = (ms: number) => Math.min(MAX_DELAY_MS, Math.max(0, Math.round(ms)));
export const nudge = (delayMs: number, direction: 1 | -1) => clampDelay(delayMs + direction * STEP_MS);

/** "Live" or "TV, 28 s behind". Under a second counts as live. */
export const chipLabel = (delayMs: number) => (delayMs < 1000 ? "Live" : `TV, ${Math.round(delayMs / 1000)} s behind`);

/** Prediction locks use real match time, so a fan who is far behind could not use them fairly. */
export const predictionsAllowed = (delayMs: number) => delayMs <= LIVE_MODE_LIMIT_MS;
