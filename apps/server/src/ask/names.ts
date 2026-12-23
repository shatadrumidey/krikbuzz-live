import type { Teams } from "@krikbuzz/engine";

export type NameMatch = { kind: "one"; name: string } | { kind: "ambiguous"; names: string[] } | { kind: "none" };

export function levenshtein(a: string, b: string): number {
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

/** Short names must be exact; longer ones may be one typo away. */
const allowedTypos = (len: number) => (len < 4 ? 0 : 1);

const squad = (teams: Teams) =>
  teams.flatMap((t) => t.players.map((p) => ({ full: p, surname: p.split(/[\s.]+/).pop()!.toLowerCase() })));

/** Players a free-text token could mean. Returns the best distance group, which may hold several players. */
function closest(teams: Teams, token: string): string[] {
  let best = Infinity;
  let names: string[] = [];
  for (const p of squad(teams)) {
    const d = levenshtein(token, p.surname);
    if (d > allowedTypos(p.surname.length) || d > best) continue;
    if (d < best) { best = d; names = []; }
    names.push(p.full);
  }
  return names;
}

const words = (text: string) => text.toLowerCase().normalize("NFKC").split(/[^a-z]+/).filter((w) => w.length >= 3);

/** Every player mentioned in a question, in order, each as one match or an ambiguous pair. */
export function findMentions(teams: Teams, question: string): NameMatch[] {
  const out: NameMatch[] = [];
  const seen = new Set<string>();
  for (const token of words(question)) {
    const hit = closest(teams, token);
    if (!hit.length) continue;
    const key = [...hit].sort().join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(hit.length === 1 ? { kind: "one", name: hit[0]! } : { kind: "ambiguous", names: hit.slice(0, 2) });
  }
  return out;
}

/** Turn a name an AI (or a rule) produced into an exact squad name, or say it is unclear. */
export function resolveName(teams: Teams, raw: string): NameMatch {
  const exact = squad(teams).filter((p) => p.full.toLowerCase() === raw.trim().toLowerCase());
  if (exact.length === 1) return { kind: "one", name: exact[0]!.full };
  const found = findMentions(teams, raw);
  if (found.length === 1) return found[0]!;
  return { kind: "none" };
}
