import { describe, expect, it } from "vitest";
import { type BallStore, MatchFeed, toEntry } from "./feed.js";

const all = Array.from({ length: 30 }, (_, i) => toEntry(`{"seq":${i + 1}}`, i + 1, 1));
const PAGE = 5;
const store: BallStore = {
  after: async (_, since) => all.filter((e) => e.seq > since).slice(0, PAGE),
  latest: async (_, count) => all.slice(-count),
  maxSeq: async () => all.length,
  runStarts: async () => [],
};

describe("a phone far behind", () => {
  it("gets every ball, even when the store answers one page at a time", async () => {
    const feed = new MatchFeed("demo", store, () => {}, 4);
    await feed.load();
    for (const since of [0, 3, 24, 26]) {
      expect((await feed.range(since)).map((e) => e.seq)).toEqual(all.slice(since).map((e) => e.seq));
    }
  });
});
