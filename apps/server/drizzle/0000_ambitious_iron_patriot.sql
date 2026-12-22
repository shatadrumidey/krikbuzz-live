CREATE TABLE "ai_calls" (
	"day" text NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"purpose" text NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "ai_calls_day_model_purpose_pk" PRIMARY KEY("day","model","purpose")
);
--> statement-breakpoint
CREATE TABLE "balls" (
	"match_id" text NOT NULL,
	"seq" integer NOT NULL,
	"run_id" integer NOT NULL,
	"innings" integer NOT NULL,
	"over" integer NOT NULL,
	"payload" jsonb NOT NULL,
	"bowled_at" timestamp with time zone NOT NULL,
	CONSTRAINT "balls_match_id_seq_pk" PRIMARY KEY("match_id","seq")
);
--> statement-breakpoint
CREATE TABLE "chat_messages" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"match_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"text" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "commentary" (
	"match_id" text NOT NULL,
	"ball_seq" integer NOT NULL,
	"text" text NOT NULL,
	"source" text NOT NULL,
	CONSTRAINT "commentary_match_id_ball_seq_pk" PRIMARY KEY("match_id","ball_seq")
);
--> statement-breakpoint
CREATE TABLE "line_library" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"situation" text NOT NULL,
	"template" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "match_runs" (
	"match_id" text NOT NULL,
	"run_id" integer NOT NULL,
	"status" text DEFAULT 'live' NOT NULL,
	"is_repeat" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "match_runs_match_id_run_id_pk" PRIMARY KEY("match_id","run_id")
);
--> statement-breakpoint
CREATE TABLE "overs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"match_id" text NOT NULL,
	"run_id" integer NOT NULL,
	"innings" integer NOT NULL,
	"over" integer NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"runs" integer,
	CONSTRAINT "overs_unique" UNIQUE("match_id","run_id","innings","over")
);
--> statement-breakpoint
CREATE TABLE "planned_balls" (
	"match_id" text NOT NULL,
	"n" integer NOT NULL,
	"payload" jsonb NOT NULL,
	"line" text,
	CONSTRAINT "planned_balls_match_id_n_pk" PRIMARY KEY("match_id","n")
);
--> statement-breakpoint
CREATE TABLE "planned_matches" (
	"id" text PRIMARY KEY NOT NULL,
	"seed" text NOT NULL,
	"status" text DEFAULT 'unused' NOT NULL,
	"used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "predictions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"over_id" bigint NOT NULL,
	"bucket" text NOT NULL,
	"points" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "predictions_user_over" UNIQUE("user_id","over_id")
);
--> statement-breakpoint
CREATE TABLE "radio_clips" (
	"match_id" text NOT NULL,
	"innings" integer NOT NULL,
	"over" integer NOT NULL,
	"file" text NOT NULL,
	"duration_ms" integer NOT NULL,
	"transcript" text NOT NULL,
	"check_result" jsonb NOT NULL,
	CONSTRAINT "radio_clips_match_id_innings_over_pk" PRIMARY KEY("match_id","innings","over")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"name" text NOT NULL,
	"role" text DEFAULT 'fan' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_over_id_overs_id_fk" FOREIGN KEY ("over_id") REFERENCES "public"."overs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "balls_run_idx" ON "balls" USING btree ("match_id","run_id");--> statement-breakpoint
CREATE INDEX "chat_match_idx" ON "chat_messages" USING btree ("match_id","id");--> statement-breakpoint
CREATE INDEX "line_library_situation_idx" ON "line_library" USING btree ("situation");