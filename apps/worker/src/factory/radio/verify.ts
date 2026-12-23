import { DEFAULT_TEAMS } from "@krikbuzz/engine";
import nameMap from "./name-map.json" with { type: "json" };
import { numbersHeard } from "./spoken.js";

const SURNAMES = [...new Set(DEFAULT_TEAMS.flatMap((t) => t.players.map((p) => p.split(/[\s.]+/).filter(Boolean).pop()!.toLowerCase())))];
const APPROVED = new Map(Object.entries(nameMap.approved as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v.toLowerCase()]));
export const SURNAME_LIST = SURNAMES;

const tokens = (text: string) => text.toLowerCase().split(/[^a-z]+/).filter(Boolean);

function distance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]!;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length]!;
}

/** Squad surnames said in a text, in order. A spelling counts only if it is exact or in the approved map. */
export function namesIn(text: string): string[] {
  const out: string[] = [];
  for (const t of tokens(text)) {
    if (SURNAMES.includes(t)) out.push(t);
    else if (APPROVED.has(t)) out.push(APPROVED.get(t)!);
  }
  return out;
}

export type Verdict = {
  ok: boolean; reasons: string[];
  expected: { numbers: string[]; names: string[] };
  heard: { numbers: string[]; names: string[] };
  suggestions: string[];
};

/**
 * The script is the truth. Every number in it must be heard, in order, and no other number may be heard.
 * Every name must be heard in order, and no other squad name may be heard.
 * Close spellings of a name are never accepted here; they are listed as suggestions for the owner to approve.
 */
export function verifyTranscript(script: string, transcript: string): Verdict {
  const expected = { numbers: numbersHeard(script), names: namesIn(script) };
  const heard = { numbers: numbersHeard(transcript), names: namesIn(transcript) };
  const reasons: string[] = [];
  if (expected.numbers.join(",") !== heard.numbers.join(",")) reasons.push(`numbers: said ${expected.numbers.join(" ") || "none"}, heard ${heard.numbers.join(" ") || "none"}`);
  if (expected.names.join(",") !== heard.names.join(",")) reasons.push(`names: said ${expected.names.join(" ") || "none"}, heard ${heard.names.join(" ") || "none"}`);
  const suggestions: string[] = [];
  const known = new Set([...SURNAMES, ...APPROVED.keys()]);
  for (const t of tokens(transcript)) {
    if (known.has(t) || t.length < 4) continue;
    const near = expected.names.find((n) => distance(t, n) <= 2);
    if (near) suggestions.push(`heard "${t}" where "${near}" was said; add "${t}": "${near}" to name-map.json if that is a fair spelling`);
  }
  return { ok: reasons.length === 0, reasons, expected, heard, suggestions };
}
