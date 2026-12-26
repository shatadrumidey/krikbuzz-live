import {
  bigint, bigserial, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique, uuid,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  role: text("role", { enum: ["fan", "admin"] }).notNull().default("fan"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const matchRuns = pgTable("match_runs", {
  matchId: text("match_id").notNull(),
  runId: integer("run_id").notNull(),
  status: text("status", { enum: ["pending", "live", "done"] }).notNull().default("live"),
  isRepeat: integer("is_repeat").notNull().default(0),
  plannedId: text("planned_id"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.matchId, t.runId] })]);

export const balls = pgTable("balls", {
  matchId: text("match_id").notNull(),
  seq: integer("seq").notNull(),
  runId: integer("run_id").notNull(),
  innings: integer("innings").notNull(),
  over: integer("over").notNull(),
  payload: jsonb("payload").notNull(),
  bowledAt: timestamp("bowled_at", { withTimezone: true }).notNull(),
}, (t) => [primaryKey({ columns: [t.matchId, t.seq] }), index("balls_run_idx").on(t.matchId, t.runId)]);

export const overs = pgTable("overs", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  matchId: text("match_id").notNull(),
  runId: integer("run_id").notNull(),
  innings: integer("innings").notNull(),
  over: integer("over").notNull(),
  status: text("status", { enum: ["open", "locked", "scored", "void"] }).notNull().default("open"),
  runs: integer("runs"),
}, (t) => [unique("overs_unique").on(t.matchId, t.runId, t.innings, t.over)]);

export const predictions = pgTable("predictions", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id),
  overId: bigint("over_id", { mode: "number" }).notNull().references(() => overs.id),
  bucket: text("bucket", { enum: ["0-5", "6-10", "11+"] }).notNull(),
  points: integer("points"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [unique("predictions_user_over").on(t.userId, t.overId)]);

export const chatMessages = pgTable("chat_messages", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  matchId: text("match_id").notNull(),
  userId: uuid("user_id").notNull().references(() => users.id),
  text: text("text").notNull(),
  status: text("status", { enum: ["ok", "blocked"] }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("chat_match_idx").on(t.matchId, t.id)]);

export const commentary = pgTable("commentary", {
  matchId: text("match_id").notNull(),
  ballSeq: integer("ball_seq").notNull(),
  text: text("text").notNull(),
  source: text("source", { enum: ["planned", "library"] }).notNull(),
}, (t) => [primaryKey({ columns: [t.matchId, t.ballSeq] })]);

export const lineLibrary = pgTable("line_library", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  situation: text("situation").notNull(),
  template: text("template").notNull(),
}, (t) => [index("line_library_situation_idx").on(t.situation)]);

export const aiCalls = pgTable("ai_calls", {
  day: text("day").notNull(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  purpose: text("purpose").notNull(),
  calls: integer("calls").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.day, t.model, t.purpose] })]);

export const plannedMatches = pgTable("planned_matches", {
  id: text("id").primaryKey(),
  seed: text("seed").notNull(),
  status: text("status", { enum: ["unused", "used"] }).notNull().default("unused"),
  usedAt: timestamp("used_at", { withTimezone: true }),
});

export const plannedBalls = pgTable("planned_balls", {
  matchId: text("match_id").notNull(),
  n: integer("n").notNull(),
  payload: jsonb("payload").notNull(),
  line: text("line"),
}, (t) => [primaryKey({ columns: [t.matchId, t.n] })]);

export const radioClips = pgTable("radio_clips", {
  matchId: text("match_id").notNull(),
  innings: integer("innings").notNull(),
  over: integer("over").notNull(),
  file: text("file").notNull(),
  durationMs: integer("duration_ms").notNull(),
  transcript: text("transcript").notNull(),
  checkResult: jsonb("check_result").notNull(),
}, (t) => [primaryKey({ columns: [t.matchId, t.innings, t.over] })]);

export const pushSubscriptions = pgTable("push_subscriptions", {
  endpoint: text("endpoint").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id),
  matchId: text("match_id").notNull(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("push_match_idx").on(t.matchId), index("push_user_idx").on(t.userId)]);
