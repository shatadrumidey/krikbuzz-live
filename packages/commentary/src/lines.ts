import type { Ball } from "@krikbuzz/shared";
import { forbiddenIn, wordsOf } from "./words.js";
import type { Situation } from "./situation.js";

export const MAX_LINE_CHARS = 110;
export const SLOTS = ["batter", "bowler", "fielder", "out", "result", "zone", "milestone"] as const;
export type Slot = (typeof SLOTS)[number];
const SLOT_RE = /\{([a-z0-9_]+)\}/g;
export const slotsIn = (template: string): string[] => [...template.matchAll(SLOT_RE)].map((m) => m[1]!);

const SHOT_WORDS: Record<string, string[]> = {
  defence: ["defend", "defended", "defends", "defensive", "block", "blocked", "blocks", "leave", "leaves", "solid", "forward"],
  edge: ["edge", "edged", "edges", "nick", "nicked", "snick", "snicked"],
  drive: ["drive", "drives", "driven", "driving"],
  cut: ["cut", "cuts", "slash", "slashed", "carve", "carved"],
  pull: ["pull", "pulls", "pulled", "hook", "hooks", "hooked"],
  sweep: ["sweep", "sweeps", "swept", "scoop", "scoops", "scooped", "reverse"],
  flick: ["flick", "flicks", "flicked", "glance", "glances", "glanced", "clip", "clips", "clipped", "tuck", "tucked"],
  loft: ["loft", "lofts", "lofted", "slog", "slogs", "slogged", "heave", "heaved", "heaves", "skied"],
};
const ZONE_WORDS = new Set([
  "cover", "midwicket", "mid-wicket", "point", "fine", "square", "long-on", "long-off", "mid-on", "mid-off", "third",
  "backward", "deep",
]);
const BOUNDARY_WORDS = new Set(["boundary", "boundaries", "maximum", "fence", "stand", "stands", "crowd", "smashed", "cleared"]);
const ROPE_RESULTS = new Set(["two", "three", "four", "five", "six", "w_caught"]);
const WICKET_WORDS = new Set([
  "wicket", "dismissed", "dismissal", "pavilion", "departs", "bowled", "caught", "lbw", "stumped",
  "run-out", "runout", "timber", "stumps", "catch", "plumb", "dismisses",
]);
const KIND_WORDS: Record<string, string[]> = {
  w_bowled: ["bowled", "timber"], w_caught: ["caught", "catch", "pouched"],
  w_lbw: ["lbw", "plumb"], w_runout: ["run-out", "runout", "mix-up"],
  w_stumped: ["stumped", "stumping"],
};
const EXTRA_WORDS = new Set(["wide", "no-ball", "noball", "bye", "byes", "legbye", "free-hit", "extra", "extras"]);
const MILESTONE_WORDS = new Set(["milestone"]);
const WIN_WORDS = new Set(["win", "wins", "won", "victory", "chase", "chased", "target", "winning"]);

/** Which slots a line may use for a pool. Slot values missing on a ball make a line unusable for that ball, not wrong. */
export function allowedSlots(poolKey: string): Set<string> {
  const result = poolKey.startsWith("flag.") ? "flag" : poolKey.split(".")[0]!;
  const out = new Set<string>(["batter", "bowler", "result"]);
  if (/^(dot|one|two|three|four|five|six)$/.test(result)) out.add("zone");
  if (result === "w_caught" || result === "w_runout" || result === "w_stumped") out.add("fielder");
  if (result.startsWith("w_")) out.add("out");
  if (poolKey === "flag.fifty" || poolKey === "flag.hundred") out.add("milestone");
  if (poolKey.startsWith("flag.")) { out.add("zone"); out.add("fielder"); out.add("out"); }
  return out;
}

export type LineCheck = { ok: true } | { ok: false; reason: string };

export function checkLine(poolKey: string, template: string, squad: Set<string>): LineCheck {
  if (template.length > MAX_LINE_CHARS) return { ok: false, reason: `longer than ${MAX_LINE_CHARS} characters` };
  const allowed = allowedSlots(poolKey);
  const slots = slotsIn(template);
  for (const s of slots) if (!allowed.has(s)) return { ok: false, reason: `slot {${s}} does not fit ${poolKey}` };
  if (new Set(slots).size !== slots.length) return { ok: false, reason: "a slot is used twice" };
  const text = template.replace(SLOT_RE, " ");
  if (/[{}]/.test(text)) return { ok: false, reason: "stray brace" };
  const bad = forbiddenIn(text, squad);
  if (bad) return { ok: false, reason: bad };

  const parts = poolKey.split(".");
  const result = poolKey.startsWith("flag.") ? "flag" : parts[0]!;
  const shot = !poolKey.startsWith("flag.") && parts.length >= 2 && parts[1] !== "powerplay" && parts[1] !== "middle" && parts[1] !== "death" ? parts[1]! : null;
  const flag = poolKey.startsWith("flag.") ? parts[1]! : null;
  const isWicket = result.startsWith("w_");
  const isBoundary = result === "four" || result === "six";
  const isExtra = ["wide", "noball", "bye", "legbye"].includes(result);

  for (const w of wordsOf(text)) {
    if (ZONE_WORDS.has(w)) return { ok: false, reason: `zone word "${w}" (zones come from the slot)` };
    for (const [group, list] of Object.entries(SHOT_WORDS)) {
      if (list.includes(w) && group !== shot && flag === null) return { ok: false, reason: `shot word "${w}" does not fit ${poolKey}` };
      if (list.includes(w) && flag !== null) return { ok: false, reason: `shot word "${w}" in a flag line` };
    }
    if (w === "rope" && !ROPE_RESULTS.has(result) && flag === null) return { ok: false, reason: `"rope" does not fit ${poolKey}` };
    if (BOUNDARY_WORDS.has(w) && !isBoundary && flag === null) return { ok: false, reason: `boundary word "${w}" does not fit ${poolKey}` };
    if (WICKET_WORDS.has(w) && !isWicket && flag !== "hattrick") return { ok: false, reason: `wicket word "${w}" does not fit ${poolKey}` };
    if (EXTRA_WORDS.has(w) && !isExtra && flag !== "freehit") return { ok: false, reason: `extras word "${w}" does not fit ${poolKey}` };
    if (MILESTONE_WORDS.has(w) && flag !== "fifty" && flag !== "hundred") return { ok: false, reason: `milestone word "${w}" does not fit ${poolKey}` };
    if (WIN_WORDS.has(w) && flag !== "win") return { ok: false, reason: `winning word "${w}" does not fit ${poolKey}` };
    if (isWicket) {
      for (const [kind, list] of Object.entries(KIND_WORDS)) if (kind !== result && list.includes(w)) return { ok: false, reason: `"${w}" describes another kind of wicket` };
    }
  }
  return { ok: true };
}

export function nearDuplicate(template: string, others: ReadonlyArray<string>, threshold = 0.8): boolean {
  const set = (t: string) => new Set(wordsOf(t.replace(SLOT_RE, " ")));
  const a = set(template);
  for (const o of others) {
    const b = set(o);
    const inter = [...a].filter((w) => b.has(w)).length;
    const union = new Set([...a, ...b]).size;
    if (union > 0 && inter / union >= threshold) return true;
  }
  return false;
}

const RESULT_TEXT: Record<string, (b: Ball) => string> = {
  dot: () => "no run", one: () => "a single", two: () => "two runs", three: () => "three runs", four: () => "four", five: () => "five runs",
  six: () => "six", wide: () => "a wide", noball: () => "a no-ball", bye: () => "a bye", legbye: () => "a leg bye",
};
const ZONE_TEXT: Record<string, string> = {
  fine_leg: "towards fine leg", square_leg: "towards square leg", midwicket: "towards midwicket", long_on: "towards long on",
  straight: "straight down the ground", long_off: "towards long off", cover: "towards cover", point: "towards point",
  third_man: "towards third man", behind_keeper: "behind the keeper", bowler: "back past the bowler",
};

export type SlotValues = Partial<Record<Slot, string>>;

export function slotValues(ball: Pick<Ball, "striker" | "bowler" | "zone" | "wicket" | "runsBat" | "extraType">, s: Situation): SlotValues {
  const v: SlotValues = { batter: ball.striker, bowler: ball.bowler };
  v.result = s.result.startsWith("w_") ? "a wicket" : RESULT_TEXT[s.result]?.(ball as Ball) ?? "a run";
  const zone = ZONE_TEXT[ball.zone];
  if (zone) v.zone = zone;
  if (ball.wicket?.fielder) v.fielder = ball.wicket.fielder;
  if (ball.wicket) v.out = ball.wicket.out;
  if (s.flags.includes("hundred")) v.milestone = "a hundred";
  else if (s.flags.includes("fifty")) v.milestone = "a fifty";
  return v;
}

/** Null when the ball lacks a value the template needs. */
export function fill(template: string, values: SlotValues): string | null {
  let missing = false;
  const out = template.replace(SLOT_RE, (_, name: string) => {
    const v = values[name as Slot];
    if (v === undefined) { missing = true; return ""; }
    return v;
  });
  if (missing) return null;
  return out.replace(/\s+/g, " ").trim().replace(/(^|[.!?]\s+)([a-z])/g, (_, lead: string, c: string) => lead + c.toUpperCase());
}
