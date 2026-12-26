import { z } from "zod";

export const SHOTS = [
  "defended", "left_alone", "edged", "straight_drive", "cover_drive", "on_drive", "cut",
  "pull", "hook", "sweep", "reverse_sweep", "flick", "glance", "lofted", "slog", "scoop", "missed",
] as const;
export const ZONES = [
  "fine_leg", "square_leg", "midwicket", "long_on", "straight", "long_off", "cover", "point",
  "third_man", "behind_keeper", "bowler", "none",
] as const;
export const BUCKETS = ["0-5", "6-10", "11+"] as const;
export const EXTRA_TYPES = ["wide", "noball", "bye", "legbye"] as const;
export const WICKET_KINDS = ["bowled", "caught", "lbw", "runout", "stumped"] as const;
export const ROLES = ["fan", "admin"] as const;

export const shotSchema = z.enum(SHOTS);
export const zoneSchema = z.enum(ZONES);
export const bucketSchema = z.enum(BUCKETS);
export const roleSchema = z.enum(ROLES);

export const wicketSchema = z.object({
  kind: z.enum(WICKET_KINDS),
  out: z.string(),
  fielder: z.string().optional(),
});

export const ballSchema = z.object({
  type: z.literal("ball"),
  matchId: z.string(),
  seq: z.number().int().positive(),
  runId: z.number().int().positive(),
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.number().int().positive(),
  ballInOver: z.number().int().positive(),
  overLabel: z.string(),
  legal: z.boolean(),
  striker: z.string(),
  nonStriker: z.string(),
  bowler: z.string(),
  runsBat: z.number().int().min(0),
  extras: z.number().int().min(0),
  extraType: z.enum(EXTRA_TYPES).nullable(),
  wicket: wicketSchema.nullable(),
  shot: shotSchema,
  zone: zoneSchema,
  speedKph: z.number(),
  overEnd: z.boolean(),
  inningsEnd: z.boolean(),
  runEnd: z.boolean(),
  score: z.object({
    runs: z.number().int(),
    wickets: z.number().int(),
    legalBalls: z.number().int(),
    target: z.number().int().nullable(),
  }),
  bowledAt: z.string(),
});
export type Ball = z.infer<typeof ballSchema>;
export type Bucket = (typeof BUCKETS)[number];
export type Shot = (typeof SHOTS)[number];
export type Zone = (typeof ZONES)[number];

export const userSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  role: roleSchema,
});
export type User = z.infer<typeof userSchema>;

export const signupBody = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(200),
  name: z.string().trim().min(1).max(60),
});
export const loginBody = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(200),
}).strict();
export const predictionBody = z.object({
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.number().int().positive().max(1000),
  bucket: bucketSchema,
}).strict();
export const chatBody = z.object({ text: z.string().trim().min(1).max(280) }).strict();
export const askBody = z.object({ question: z.string().trim().min(1).max(300) }).strict();
export const sinceQuery = z.object({
  since: z.coerce.number().int().min(0).default(0),
});

export const errorBody = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

export const chatMessageSchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  text: z.string(),
  createdAt: z.string(),
});
export type ChatMessage = z.infer<typeof chatMessageSchema>;

export const leaderSchema = z.object({
  userId: z.string(),
  name: z.string(),
  points: z.number().int(),
  rank: z.number().int(),
});
export type Leader = z.infer<typeof leaderSchema>;

export const FACT_KINDS = [
  "runs", "balls", "economy", "player", "wickets", "overs", "rate", "fours", "sixes", "over", "team", "label",
] as const;
/** How a phone adds the balls up to check a fact. "none" means the fact is a name or a derived figure. */
export const FACT_CALCS = [
  "sum_bat", "sum_total", "sum_charged", "count", "count_faced", "count_legal", "overs", "run_rate", "economy", "balls_left", "none",
] as const;

export const factSchema = z.object({
  slot: z.string(),
  kind: z.enum(FACT_KINDS),
  value: z.union([z.string(), z.number()]),
  seqs: z.array(z.number().int()),
  calc: z.enum(FACT_CALCS),
  start: z.number().int().optional(),
  end: z.number().int().optional(),
});
export type Fact = z.infer<typeof factSchema>;

const round2 = (n: number) => Math.round(n * 100) / 100;
const MAX_BALLS = 120;

/** Add the balls behind a fact up the way its `calc` says. Returns null for facts that cannot be re-added. */
export function recompute(fact: Pick<Fact, "calc" | "seqs">, bySeq: ReadonlyMap<number, Ball>): number | string | null {
  const balls: Ball[] = [];
  for (const s of fact.seqs) {
    const b = bySeq.get(s);
    if (!b) return null;
    balls.push(b);
  }
  const legal = balls.filter((b) => b.legal).length;
  const sum = (f: (b: Ball) => number) => balls.reduce((n, b) => n + f(b), 0);
  const charged = (b: Ball) => b.runsBat + (b.extraType === "wide" || b.extraType === "noball" ? b.extras : 0);
  switch (fact.calc) {
    case "sum_bat": return sum((b) => b.runsBat);
    case "sum_total": return sum((b) => b.runsBat + b.extras);
    case "sum_charged": return sum(charged);
    case "count": return balls.length;
    case "count_faced": return balls.filter((b) => b.extraType !== "wide").length;
    case "count_legal": return legal;
    case "overs": return `${Math.floor(legal / 6)}.${legal % 6}`;
    case "run_rate": return legal === 0 ? 0 : round2((sum((b) => b.runsBat + b.extras) * 6) / legal);
    case "economy": return legal === 0 ? 0 : round2((sum(charged) * 6) / legal);
    case "balls_left": return MAX_BALLS - legal;
    case "none": return null;
  }
}

export function factAddsUp(fact: Pick<Fact, "calc" | "seqs" | "value">, bySeq: ReadonlyMap<number, Ball>): boolean {
  if (fact.calc === "none") return true;
  const got = recompute(fact, bySeq);
  return got !== null && String(got) === String(fact.value);
}

export const serverMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("welcome"), server: z.string(), seat: z.number().int(), seatKey: z.string(),
    latestSeq: z.number().int(), serverTime: z.number(),
  }),
  ballSchema,
  // `at` is the server time (ms) the event belongs to. TV Sync holds each message until `at` plus the fan's delay.
  z.object({ type: z.literal("commentary"), ballSeq: z.number().int(), text: z.string(), at: z.number().optional() }),
  z.object({
    type: z.literal("over_result"), runId: z.number().int(), innings: z.number().int(),
    over: z.number().int(), runs: z.number().int(), bucket: bucketSchema, at: z.number().optional(),
  }),
  z.object({ type: z.literal("leaderboard"), leaders: z.array(leaderSchema), at: z.number().optional() }),
  z.object({ type: z.literal("chat_batch"), messages: z.array(chatMessageSchema), hidden: z.number().int() }),
  z.object({
    type: z.literal("summary"), runId: z.number().int(), innings: z.number().int(),
    highlights: z.array(z.string()), at: z.number().optional(),
  }),
  z.object({
    type: z.literal("recap"), runId: z.number().int(), innings: z.number().int(), over: z.number().int(),
    audioUrl: z.string(), durationMs: z.number().int(), transcript: z.string(), at: z.number(),
  }),
  z.object({ type: z.literal("pong"), t: z.number(), serverTime: z.number() }),
]);
export type ServerMessage = z.infer<typeof serverMessageSchema>;

export const clientMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ping"), t: z.number() }),
  z.object({ type: z.literal("seen"), ballSeq: z.number().int(), ms: z.number() }),
]);
export type ClientMessage = z.infer<typeof clientMessageSchema>;

export const MATCH_IDS = ["demo", "lab"] as const;
export const BALL_INTERVAL_MS = 2500;
export const SEATS_PER_SERVER = 10_000;
export const NEIGHBOURS: Record<Bucket, Bucket[]> = {
  "0-5": ["6-10"],
  "6-10": ["0-5", "11+"],
  "11+": ["6-10"],
};
export function bucketOf(runs: number): Bucket {
  return runs <= 5 ? "0-5" : runs <= 10 ? "6-10" : "11+";
}
export function pointsFor(guess: Bucket, actual: Bucket): number {
  if (guess === actual) return 10;
  return NEIGHBOURS[guess].includes(actual) ? 3 : 0;
}

// The worker posts to whatever address a browser hands in, so only the browsers' own push services are accepted.
const PUSH_HOSTS = ["fcm.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com"];
export const isPushEndpoint = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.port === "" && !url.username && !url.password
      && PUSH_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
};
const endpoint = z.string().max(1000).refine(isPushEndpoint, "unknown push service");
const base64url = z.string().regex(/^[A-Za-z0-9_-]+={0,2}$/).max(200);
export const pushSubscribeBody = z.object({ endpoint, keys: z.object({ p256dh: base64url, auth: base64url }) });
export const pushRemoveBody = z.object({ endpoint }).strict();
