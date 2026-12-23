import type { Int32Series } from "./series.js";

export type FanVerdict = { first: number; last: number; received: number; missing: number; repeated: number; outOfOrder: number; unknown: number };

/**
 * Compares what a fan received with the database. `expectedEnd` is the last ball the fan should have by now,
 * or 0 when the fan left early and only its own span (first to last received) is checked.
 */
export function verifyFan(seqs: Int32Series, reference: ReadonlySet<number>, expectedEnd: number): FanVerdict {
  const seen = new Set<number>();
  let repeated = 0, outOfOrder = 0, unknown = 0, prev = 0;
  for (let i = 0; i < seqs.length; i++) {
    const s = seqs.at(i);
    if (seen.has(s)) repeated++;
    else if (s < prev) outOfOrder++;
    seen.add(s);
    if (!reference.has(s)) unknown++;
    if (s > prev) prev = s;
  }
  const first = seqs.length ? seqs.at(0) : 0;
  const last = seqs.length ? prev : 0;
  const end = expectedEnd > 0 ? Math.max(expectedEnd, last) : last;
  let missing = 0;
  if (first > 0) for (let s = first; s <= end; s++) if (reference.has(s) && !seen.has(s)) missing++;
  return { first, last, received: seqs.length, missing, repeated, outOfOrder, unknown };
}
