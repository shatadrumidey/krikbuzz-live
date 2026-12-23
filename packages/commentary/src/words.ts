/** Words that carry a number. AI-written text may never contain one; code prints numbers through slots. */
export const NUMBER_WORDS = new Set([
  "zero", "nil", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen",
  "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty", "thirty", "forty", "fifty", "sixty", "seventy",
  "eighty", "ninety", "hundred", "thousand", "million", "century", "ton", "duck", "hattrick", "hat-trick", "couple", "dozen",
  "single", "singles", "double", "doubles", "triple", "twice", "thrice", "once", "pair", "both", "half", "score-card",
]);

type NamedTeam = { name: string; players: string[] };

export function squadWords(teams: ReadonlyArray<NamedTeam>): Set<string> {
  const out = new Set<string>();
  for (const t of teams) {
    for (const w of t.name.split(/\s+/)) out.add(w.toLowerCase());
    for (const p of t.players) for (const w of p.split(/[\s.]+/)) if (w.length > 1) out.add(w.toLowerCase());
  }
  return out;
}

export const wordsOf = (text: string): string[] => text.toLowerCase().split(/[^a-z-]+/).filter(Boolean);

/** The first digit, number word or squad name in text that is not a slot, or null. */
export function forbiddenIn(text: string, squad: Set<string>): string | null {
  if (/\d/.test(text)) return "contains a digit";
  for (const w of wordsOf(text)) {
    if (NUMBER_WORDS.has(w) || NUMBER_WORDS.has(w.replace(/-/g, ""))) return `number word "${w}"`;
    if (squad.has(w)) return `squad name "${w}"`;
  }
  return null;
}
