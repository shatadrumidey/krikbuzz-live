import type { Teams } from "@krikbuzz/engine";
import type { Ball } from "@krikbuzz/shared";
import aiLibrary from "./ai-library.json" with { type: "json" };
import library from "./library.json" with { type: "json" };
import { checkLine, fill, slotValues } from "./lines.js";
import { type BallLike, type Situation, poolKeys, situationOf } from "./situation.js";
import { squadWords } from "./words.js";

export type Library = Record<string, string[]>;
export const RECENT_BALLS = 40;
const MIN_FRESH = 3;

export const SEED_LIBRARY: Library = library as Library;
export const AI_LIBRARY: Library = aiLibrary as Library;

const BUILT_IN = new Set(Object.values(SEED_LIBRARY).flat());

/** Built-in, saved AI and database lines, keeping only those that pass the checker. */
export function buildLibrary(teams: Teams, extra: Library = {}): Library {
  const squad = squadWords(teams);
  const out: Library = {};
  for (const source of [SEED_LIBRARY, AI_LIBRARY, extra]) {
    for (const [key, lines] of Object.entries(source)) {
      for (const t of lines) {
        if (!checkLine(key, t, squad).ok) continue;
        const list = (out[key] ??= []);
        if (!list.includes(t)) list.push(t);
      }
    }
  }
  return out;
}

export type Line = { text: string; key: string; template: string };

/** Picks one line per ball. The same template is not used twice within RECENT_BALLS balls. */
export class LinePicker {
  private recent: string[] = [];
  constructor(private lib: Library, private rng: () => number = Math.random) {}

  /** `earlier`: every ball of the run before this one. Never calls anything slow, never fails. */
  pick(ball: BallLike, earlier: ReadonlyArray<BallLike>): Line {
    const s = situationOf(ball, earlier);
    const line = this.choose(ball as Ball, s);
    this.recent.push(line.template);
    if (this.recent.length > RECENT_BALLS) this.recent.shift();
    return line;
  }

  private choose(ball: Ball, s: Situation): Line {
    const values = slotValues(ball, s);
    const keys = poolKeys(s);
    const usable: Array<{ key: string; template: string; text: string }> = [];
    const gathered = (from: string[], allow: (t: string) => boolean) => {
      const out: typeof usable = [];
      for (const key of from) {
        for (const template of this.lib[key] ?? []) {
          const text = fill(template, values);
          if (text !== null && allow(template)) out.push({ key, template, text });
        }
        if (out.length >= MIN_FRESH) break;
      }
      return out;
    };
    const unused = (t: string) => !this.recent.includes(t);
    const written = (t: string) => unused(t) && !BUILT_IN.has(t);
    // AI-written lines go first, but a milestone ball keeps a milestone line
    const flagged = keys.slice(0, s.flags.length);
    for (const [from, allow] of [[flagged, written], [flagged, unused], [keys, written], [keys, unused]] as const) {
      usable.push(...gathered(from, allow));
      if (usable.length > 0) break;
    }
    if (usable.length === 0) {
      // every line was used lately: take the one used longest ago
      const all = gathered(keys, () => true);
      all.sort((a, b) => this.recent.lastIndexOf(a.template) - this.recent.lastIndexOf(b.template));
      usable.push(...all.slice(0, 1));
    }
    const chosen = usable[Math.floor(this.rng() * usable.length)];
    if (chosen) return chosen;
    return { key: s.result, template: "", text: values.batter ? `${values.batter} faces ${values.bowler}.` : "Play goes on." };
  }
}
