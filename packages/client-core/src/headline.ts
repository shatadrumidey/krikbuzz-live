import type { LiveState } from "./store.js";

const oversOf = (legalBalls: number) => `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;

/** "88/2 (11.3)". The page title, the score and every notification must be built from this and nothing else. */
export function headline(state: Pick<LiveState, "balls">): string | null {
  const last = state.balls[state.balls.length - 1];
  return last ? `${last.score.runs}/${last.score.wickets} (${oversOf(last.score.legalBalls)})` : null;
}
