import { describe, expect, it } from "vitest";
import { alertStep } from "./push.js";

describe("wicket alerts and TV Sync", () => {
  it("pauses alerts when the fan is watching behind: an alert would show the wicket before their TV does", () => {
    expect(alertStep({ on: true, delayed: true, pausedFor: null, matchId: "demo" })).toBe("pause");
  });
  it("resumes them on going live, for the match that was paused", () => {
    expect(alertStep({ on: true, delayed: false, pausedFor: "demo", matchId: "demo" })).toBe("resume");
  });
  it("does nothing otherwise: alerts off, never paused, or another match's page", () => {
    expect(alertStep({ on: false, delayed: true, pausedFor: null, matchId: "demo" })).toBe("none");
    expect(alertStep({ on: true, delayed: false, pausedFor: null, matchId: "demo" })).toBe("none");
    expect(alertStep({ on: true, delayed: false, pausedFor: "demo", matchId: "lab" })).toBe("none");
  });
});
