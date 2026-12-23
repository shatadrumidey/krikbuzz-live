import { Redis } from "ioredis";
import type { Db } from "@krikbuzz/db";
import { REDIS_URL, SEAT_BASE } from "../config.js";
import { dbStore } from "./dbstore.js";
import { MatchFeed, toEntry } from "./feed.js";
import { Hub } from "./hub.js";

export const MATCH_IDS = ["demo", "lab"] as const;

export type Live = { feeds: Map<string, MatchFeed>; hub: Hub; stop: () => Promise<void> };

export async function startLive(db: Db, log: (m: string) => void): Promise<Live> {
  const store = dbStore(db);
  const feeds = new Map<string, MatchFeed>();
  for (const id of MATCH_IDS) {
    const feed = new MatchFeed(id, store, log);
    await feed.load();
    feed.startPolling();
    feeds.set(id, feed);
  }
  const hub = new Hub([...feeds.values()], SEAT_BASE, log);

  // Redis can drop a message or go away. The feed fills gaps from Postgres either way.
  const sub = new Redis(REDIS_URL, { maxRetriesPerRequest: null });
  sub.on("error", () => {});
  await sub.subscribe(...MATCH_IDS.flatMap((id) => [`match:${id}`, `events:${id}`])).catch(() => {});
  sub.on("message", (channel, message) => {
    if (channel.startsWith("events:")) {
      hub.rooms.get(channel.slice("events:".length))?.broadcast(message);
      return;
    }
    const feed = feeds.get(channel.slice("match:".length));
    if (!feed) return;
    try {
      const b = JSON.parse(message) as { seq: number; runId: number };
      void feed.ingest(toEntry(message, b.seq, b.runId));
    } catch { /* ignore a bad message */ }
  });
  return {
    feeds, hub,
    stop: async () => {
      await hub.drain();
      for (const f of feeds.values()) f.stopPolling();
      sub.disconnect();
    },
  };
}
