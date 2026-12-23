import { createHash } from "node:crypto";
import type { Teams } from "@krikbuzz/engine";
import type { Fact } from "@krikbuzz/shared";
import { checkSentence } from "./checker.js";
import sentences from "./sentences.json" with { type: "json" };
import type { FactDraft, ToolName, ToolResult } from "./types.js";

type Bank = Record<string, Record<string, string[]>>;
const BANK = sentences as Bank;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Every slot prints its own unit, so swapped slots can never print a wrong kind of number. */
export function printFact(f: FactDraft): string {
  const v = f.value;
  const n = Number(v);
  switch (f.kind) {
    case "runs": return plural(n, "run", "runs");
    case "balls": return plural(n, "ball", "balls");
    case "wickets": return plural(n, "wicket", "wickets");
    case "fours": return plural(n, "four", "fours");
    case "sixes": return plural(n, "six", "sixes");
    case "economy": return `economy ${v}`;
    case "overs": return `${v} overs`;
    case "rate": return `${v} runs an over`;
    case "over": return `over ${v}`;
    default: return String(v);
  }
}

export type Rendered = { answer: string; facts: Fact[] };

const pickIndex = (seed: string, n: number) => parseInt(createHash("sha256").update(seed).digest("hex").slice(0, 8), 16) % n;

/** Fills one pre-checked sentence with facts. Returns the text and where each fact sits in it. */
export function render(tool: ToolName, result: ToolResult, seed: string, teams: Teams): Rendered {
  const variant = result.variant === "cannot" ? "default" : result.variant;
  const useTool: ToolName = result.variant === "cannot" ? "cannot_answer" : tool;
  const options = (BANK[useTool]?.[variant] ?? []).filter((s) => checkSentence(useTool, variant, s, teams).ok);
  if (!options.length) return render("cannot_answer", { variant: "default", facts: [] }, seed, teams);
  const template = options[pickIndex(`${seed}|${useTool}|${variant}`, options.length)]!;

  const bySlot = new Map(result.facts.map((f) => [f.slot, f]));
  let answer = "";
  let cursor = 0;
  const facts: Fact[] = [];
  for (const m of template.matchAll(/\{([a-z0-9_]+)\}/g)) {
    const draft = bySlot.get(m[1]!);
    if (!draft) return render("cannot_answer", { variant: "default", facts: [] }, seed, teams);
    answer += template.slice(cursor, m.index);
    const text = printFact(draft);
    facts.push({ ...draft, start: answer.length, end: answer.length + text.length });
    answer += text;
    cursor = m.index! + m[0].length;
  }
  answer += template.slice(cursor);
  return { answer, facts };
}
