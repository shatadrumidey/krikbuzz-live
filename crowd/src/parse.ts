/**
 * Balls are the only messages worth reading in full detail, and even for them we only need two fields.
 * The server writes a ball as {"type":"ball",...,"seq":N,...,"bowledAt":"ISO"} so we find those by position.
 */
const BALL_PREFIX = '{"type":"ball"';

export type FastBall = { seq: number; bowledAt: number };

export function fastBall(text: string): FastBall | null {
  if (!text.startsWith(BALL_PREFIX)) return null;
  const s = text.indexOf('"seq":');
  const b = text.lastIndexOf('"bowledAt":"');
  if (s < 0 || b < 0) return null;
  let seq = 0;
  let i = s + 6;
  for (let c = text.charCodeAt(i); c >= 48 && c <= 57; c = text.charCodeAt(++i)) seq = seq * 10 + (c - 48);
  const bowledAt = Date.parse(text.slice(b + 12, b + 36));
  return Number.isNaN(bowledAt) || seq === 0 ? null : { seq, bowledAt };
}

export type Moment = { seq: number; over: number; innings: 1 | 2; overEnd: boolean; wicket: boolean; runs: number; inningsEnd: boolean; runEnd: boolean; bowledAt: number };

/** Full read, used only by the one controller connection. */
export function readMoment(text: string): Moment | null {
  if (!text.startsWith(BALL_PREFIX)) return null;
  try {
    const b = JSON.parse(text) as { seq: number; over: number; innings: 1 | 2; overEnd: boolean; wicket: unknown; runsBat: number; inningsEnd: boolean; runEnd: boolean; bowledAt: string };
    return { seq: b.seq, over: b.over, innings: b.innings, overEnd: b.overEnd, wicket: b.wicket !== null, runs: b.runsBat, inningsEnd: b.inningsEnd, runEnd: b.runEnd, bowledAt: Date.parse(b.bowledAt) };
  } catch { return null; }
}
