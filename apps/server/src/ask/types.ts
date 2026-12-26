import type { Ball, Fact } from "@krikbuzz/shared";
import type { Teams } from "@krikbuzz/engine";

export type FactDraft = Omit<Fact, "start" | "end">;
export type ToolResult = { variant: string; facts: FactDraft[] };

export const TOOL_NAMES = [
  "score", "top_scorer", "top_wicket_taker", "batter", "bowler", "over_summary", "partnership", "phase",
  "last_wicket", "first_wicket", "boundaries", "required_rate", "compare_batters", "clarify", "cannot_answer",
] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export type Phase = "powerplay" | "middle" | "death";
export type ToolArgs = { team?: string; name?: string; name2?: string; over?: number; current?: boolean; inOver?: boolean; phase?: Phase; names?: string[] };
export type ToolCall = { tool: ToolName; args: ToolArgs };

/** The current run's balls, in order, and the two squads. Tools read nothing else. */
export type Ctx = { balls: Ball[]; teams: Teams };
