const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

/** 0 to 999 as English words, the way a commentator says them. */
export function words(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999) throw new Error(`cannot speak ${n}`);
  if (n < 20) return ONES[n]!;
  if (n < 100) return TENS[Math.floor(n / 10)]! + (n % 10 ? `-${ONES[n % 10]}` : "");
  return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` and ${words(n % 100)}` : ""}`;
}

/** "eighty-eight for two" */
export const spokenScore = (runs: number, wickets: number) => `${words(runs)} for ${words(wickets)}`;

/** Overs as people say them: 11.3 is "eleven point three", 12.0 is "twelve". */
export function spokenOvers(legalBalls: number): string {
  const whole = Math.floor(legalBalls / 6);
  const rest = legalBalls % 6;
  return rest === 0 ? words(whole) : `${words(whole)} point ${words(rest)}`;
}

export const spokenRuns = (n: number) => (n === 0 ? "no runs" : `${words(n)} ${n === 1 ? "run" : "runs"}`);
export const spokenOversWithUnit = (legalBalls: number) => `${spokenOvers(legalBalls)} ${legalBalls === 6 ? "over" : "overs"}`;
export const spokenWickets = (n: number) => `${words(n)} ${n === 1 ? "wicket" : "wickets"}`;

const WORD_VALUE = new Map<string, number>();
ONES.forEach((w, i) => WORD_VALUE.set(w, i));
TENS.forEach((w, i) => { if (w) WORD_VALUE.set(w, i * 10); });

/** Every number said in a text, in order. Digits and number words both count; "point" joins "eleven point three" into 11.3. */
export function numbersHeard(text: string): string[] {
  const tokens = text.toLowerCase().replace(/(\d),(\d)/g, "$1$2").split(/[^a-z0-9.-]+/).map((t) => t.replace(/^[.-]+|[.-]+$/g, "")).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (/^\d+(\.\d+)?$/.test(t)) { out.push(t); continue; }
    const parts = t.split("-");
    if (!parts.every((p) => WORD_VALUE.has(p) || p === "hundred")) continue;
    let value = 0;
    for (const p of parts) value += p === "hundred" ? 0 : WORD_VALUE.get(p)!;
    const next = tokens[i + 1];
    if (parts.length === 1 && value >= 20 && value % 10 === 0 && next && WORD_VALUE.has(next) && WORD_VALUE.get(next)! >= 1 && WORD_VALUE.get(next)! <= 9) { value += WORD_VALUE.get(next)!; i++; }
    if (tokens[i + 1] === "hundred") {
      value *= 100; i++;
      if (tokens[i + 1] === "and") i++;
      const tail = tokens[i + 1]?.split("-");
      if (tail?.every((p) => WORD_VALUE.has(p))) { value += tail.reduce((n, p) => n + WORD_VALUE.get(p)!, 0); i++; }
    }
    if (tokens[i + 1] === "point" && tokens[i + 2] && WORD_VALUE.has(tokens[i + 2]!)) { out.push(`${value}.${WORD_VALUE.get(tokens[i + 2]!)}`); i += 2; continue; }
    out.push(String(value));
  }
  return out;
}
