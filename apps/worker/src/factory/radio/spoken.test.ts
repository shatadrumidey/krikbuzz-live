import { describe, expect, it } from "vitest";
import { numbersHeard, spokenOvers, spokenScore, words } from "./spoken.js";

describe("spoken forms", () => {
  it("says scores and overs the way a commentator does", () => {
    expect(spokenScore(88, 2)).toBe("eighty-eight for two");
    expect(spokenOvers(69)).toBe("eleven point three");
    expect(spokenOvers(72)).toBe("twelve");
    expect(words(0)).toBe("zero");
    expect(words(105)).toBe("one hundred and five");
  });

  it("reads every number back out of speech or digits, in order", () => {
    for (let n = 0; n < 400; n++) expect(numbersHeard(words(n)), words(n)).toEqual([String(n)]);
    expect(numbersHeard("It is eighty-eight for two after eleven point three overs.")).toEqual(["88", "2", "11.3"]);
    expect(numbersHeard("88 for 2 after 11.3 overs")).toEqual(["88", "2", "11.3"]);
    expect(numbersHeard("Kashyap strikes and that is the end")).toEqual([]);
  });
});

describe("spoken forms, more", () => {
  it("handles a speech-to-text that drops the hyphen and the unit words", async () => {
    const { numbersHeard: heard, spokenOversWithUnit, spokenRuns } = await import("./spoken.js");
    expect(heard("eighty eight for two after twelve overs")).toEqual(["88", "2", "12"]);
    expect(spokenRuns(0)).toBe("no runs");
    expect(spokenRuns(1)).toBe("one run");
    expect(spokenOversWithUnit(6)).toBe("one over");
    expect(spokenOversWithUnit(70)).toBe("eleven point four overs");
  });
});
