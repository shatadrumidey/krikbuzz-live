import { describe, expect, it } from "vitest";
import { enqueue } from "./radio.js";

const clip = (over: number, audioUrl = `/a/${over}`) => ({ over, audioUrl });

describe("radio queue", () => {
  it("keeps only the newest over clip waiting, so the voices never fall behind", () => {
    expect(enqueue([clip(3)], clip(4))).toEqual([clip(4)]);
  });
  it("never drops the innings show (over 0), and plays it in the order it came", () => {
    const afterLastOver = enqueue(enqueue([], clip(20)), clip(0));
    expect(afterLastOver).toEqual([clip(20), clip(0)]);
    expect(enqueue([clip(0)], clip(1))).toEqual([clip(0), clip(1)]);
    expect(enqueue([clip(0), clip(1)], clip(2))).toEqual([clip(0), clip(2)]);
  });
});
