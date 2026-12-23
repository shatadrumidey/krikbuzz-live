import { describe, expect, it } from "vitest";
import { verifyTranscript } from "./verify.js";

const script = "Wicket! Parker strikes, and Fisher is on the way back. It is eighty-eight for two after eleven point three overs.";

describe("listening check", () => {
  it("accepts the same words in digits or words", () => {
    expect(verifyTranscript(script, "Wicket! Parker strikes and Fisher is on the way back. It is 88 for 2 after 11.3 overs.").ok).toBe(true);
    expect(verifyTranscript(script, script).ok).toBe(true);
  });

  it("rejects a changed, missing, extra or reordered number", () => {
    for (const heard of [
      "Parker Fisher. It is eighty-eight for three after eleven point three overs.",
      "Parker Fisher. It is eighty-eight for two after eleven point four overs.",
      "Parker Fisher. It is eighty-eight for two.",
      "Parker Fisher. It is eighty-eight for two after eleven point three overs, nine runs.",
      "Parker Fisher. It is two for eighty-eight after eleven point three overs.",
    ]) expect(verifyTranscript(script, heard).ok, heard).toBe(false);
  });

  it("rejects a wrong, missing or extra name, and a near spelling is only a suggestion", () => {
    const nums = "It is eighty-eight for two after eleven point three overs.";
    expect(verifyTranscript(script, `Parker and Cooper. ${nums}`).ok).toBe(false);
    expect(verifyTranscript(script, `Parker. ${nums}`).ok).toBe(false);
    expect(verifyTranscript(script, `Parker and Fisher and Dawson. ${nums}`).ok).toBe(false);
    const near = verifyTranscript(script, `Parker and Fischer. ${nums}`);
    expect(near.ok).toBe(false);
    expect(near.suggestions.join(" ")).toContain("fischer");
  });
});
