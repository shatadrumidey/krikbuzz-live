const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF\u00AD]/g;
const SYMBOLS: Record<string, string> = { "@": "a", "4": "a", "3": "e", "1": "i", "!": "i", "|": "i", "0": "o", "$": "s", "5": "s", "7": "t", "+": "t", "8": "b", "(": "c", "€": "e", "ph": "f" };
const URL_PATTERN = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|in|net|org|io|co|me|ly|xyz|gg)\b)/i;
const EMOJI_ONLY = /^[\p{Extended_Pictographic}\p{Emoji_Component}\s\u200d\ufe0f]+$/u;

export const hasLink = (text: string) => URL_PATTERN.test(text.normalize("NFKC"));
export const isEmojiOnly = (text: string) => EMOJI_ONLY.test(text.trim()) && /\p{Extended_Pictographic}/u.test(text);

/** Lower case, drop zero-width characters, join spaced-out letters ("f u c k"), split into words. */
export function tokens(text: string): string[] {
  const base = text.normalize("NFKC").replace(ZERO_WIDTH, "").toLowerCase();
  const raw = base.split(/[^\p{L}\p{M}\p{N}@$!|+()€]+/u).filter(Boolean);
  const out: string[] = [];
  let run = "";
  const flush = () => { if (run.length > 1) out.push(run); else if (run) out.push(run); run = ""; };
  for (const t of raw) {
    if ([...t].length === 1 && /[\p{L}@$!|+()€\d]/u.test(t)) run += t;
    else { flush(); out.push(t); }
  }
  flush();
  return out;
}

const collapseToTwo = (t: string) => t.replace(/(.)\1{2,}/gu, "$1$1");
const collapseToOne = (t: string) => t.replace(/(.)\1+/gu, "$1");
const swapSymbols = (t: string) => (/^\d+$/.test(t) ? t : [...t].map((c) => SYMBOLS[c] ?? c).join(""));

/** Every spelling a token could be hiding behind: symbols swapped, repeated letters squeezed. */
export function variants(token: string): string[] {
  const swapped = swapSymbols(token);
  const set = new Set<string>();
  for (const t of [token, swapped]) {
    set.add(t);
    set.add(collapseToTwo(t));
    set.add(collapseToOne(t));
  }
  return [...set].filter(Boolean);
}

/** Forms a listed word is stored under. Short words are not squeezed (it would turn "ass" into "as"). */
export function listForms(word: string): string[] {
  const set = new Set([word, collapseToTwo(word)]);
  const one = collapseToOne(word);
  if ([...one].length >= 4) set.add(one);
  return [...set];
}
