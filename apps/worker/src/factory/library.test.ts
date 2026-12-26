import { describe, expect, it } from "vitest";
import { librarySystem, wellPlaced } from "./library.js";

describe("AI line library prompt", () => {
  it("rejects a preposition in front of the zone slot, which already carries its own", () => {
    for (const bad of ["{batter} works it to {zone}.", "Placed into {zone} by {batter}.", "A push in {zone}.", "They swap ends after {zone}."]) expect(wellPlaced(bad)).toBe(false);
    for (const good of ["{batter} works it {zone}.", "Away it goes, {zone}."]) expect(wellPlaced(good)).toBe(true);
  });
  it("asks for several situations at once and never offers the result slot", () => {
    const prompt = librarySystem(["dot", "w_caught"]);
    expect(prompt).not.toContain("{result}");
    expect(prompt).toContain("{fielder}");
  });
});
