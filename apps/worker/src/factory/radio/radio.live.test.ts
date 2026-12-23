import { describe, expect, it } from "vitest";
import { DEFAULT_TEAMS, playMatch } from "@krikbuzz/engine";
import { pcmSeconds, synthesize, transcribe } from "./gradium.js";
import { type OverFacts, fillTemplate, fittingScripts, overFacts, TEMPLATES } from "./script.js";
import { verifyTranscript } from "./verify.js";

/** Spends a little Gradium credit (speech-to-text only). Run with: pnpm test:radio */
const key = process.env.GRADIUM_API_KEY;
const facts = overFacts(playMatch(DEFAULT_TEAMS, 11));

const changes: Array<[string, (f: OverFacts) => OverFacts]> = [
  ["the runs of the score are three higher", (f) => ({ ...f, runs: f.runs + 3 })],
  ["one more wicket in the score", (f) => ({ ...f, wickets: f.wickets + 1 })],
  ["one more over in the overs", (f) => ({ ...f, legalBalls: f.legalBalls + 6 })],
  ["the runs in the over are five higher", (f) => ({ ...f, overRuns: f.overRuns + 5 })],
  ["the score is turned round", (f) => ({ ...f, runs: f.wickets, wickets: f.runs % 10 })],
];

describe.skipIf(!key)("the listening check against audio made from wrong numbers", () => {
  it.each(changes)("rejects audio where %s", async (_name, change) => {
    const f = facts.find((x) => x.kind === "normal" && x.runs >= 20 && fittingScripts(x).length > 0)!;
    const honest = fittingScripts(f)[0]!;
    const index = Number(honest.template.split(":")[1]);
    const wrongFacts = change(f);
    const wrongLines = fillTemplate(TEMPLATES[f.kind][index]!, wrongFacts);
    const pcm = await synthesize(key!, wrongLines);
    expect(pcmSeconds(pcm)).toBeGreaterThan(3);
    const heard = await transcribe(key!, pcm);
    const verdict = verifyTranscript(honest.spoken, heard);
    expect(verdict.ok, `heard: ${heard}`).toBe(false);
    expect(verdict.reasons.join(" ")).toContain("numbers");
  }, 90_000);
});
