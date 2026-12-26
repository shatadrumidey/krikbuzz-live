import { describe, expect, it } from "vitest";
import { enqueue } from "./radio.js";

const clip = (over: number) => ({ over });

describe("radio queue", () => {
  it("keeps only the newest over clip waiting", () => {
    expect(enqueue([clip(3)], clip(4))).toEqual([clip(4)]);
  });
  it("never starts the innings show by itself: it runs over a minute and falls far behind the screen", () => {
    expect(enqueue([], clip(0))).toEqual([]);
    expect(enqueue([clip(20)], clip(0))).toEqual([clip(20)]);
  });
});
