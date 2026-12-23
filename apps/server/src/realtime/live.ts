import { Redis } from "ioredis";
import type { Db } from "@krikbuzz/db";
import { REDIS_URL, SEAT_BASE } from "../config.js";
import { dbStore } from "./dbstore.js";
import { MatchFeed, toEntry } from "./feed.js";
import { ChatFanout } from "../chat/fanout.js";
import { Hub } from "./hub.js";
import type { ChatMessage } from "@krikbuzz/shared";

export const MATCH_IDS = ["demo", "lab"] as const;
const WATCHED_TTL_SECONDS = 300;
const WATCHED_REFRESH_MS = 30_000;

export type Live = { feeds: Map<string, MatchFeed>; hub: Hub; chat: Map<string, ChatFanout>; stop: () => Promise<void> };

export async function startLive(db: Db, log: (m: string) => void): Promise<Live> {
  const store = dbStore(db);
  const feeds = new Map<string, MatchFeed>();
  for (const id of MATCH_IDS) {
    const feed = new MatchFeed(id, store, log);
    await feed.load();
    feed.startPolling();
    feeds.set(id, feed);
  }
  // The worker spends a planned match only if somebody watched in the last five minutes.
  const flag = new Redis(REDIS_URL, { maxRetriesPerRequest: 1 });
  flag.on("error", () => {});
  const markWatched = (id: string) => void flag.set(`watched:${id}`, "1", "EX", WATCHED_TTL_SECONDS).catch(() => {});
  const hub = new Hub([...feeds.values()], SEAT_BASE, log, markWatched);
  const keepWatched = setInterval(() => { for (const [id, room] of hub.rooms) if (room.clients.size > 0) markWatched(id); }, WATCHED_REFRESH_MS);
  const chat = new Map<string, ChatFanout>();
  for (const id of MATCH_IDS) chat.set(id, new ChatFanout((json) => hub.rooms.get(id)?.broadcast(json)));

  // Redis can drop a message or go away. The feed fills gaps from Postgres either way.
  const sub = new Redis(REDIS_URL, { maxRetriesPerRequest: null });
  sub.on("error", () => {});
  // Not awaited: with Redis down at start the server must still come up and serve from Postgres.
  void sub.subscribe(...MATCH_IDS.flatMap((id) => [`match:${id}`, `events:${id}`, `chat:${id}`])).catch(() => {});
  sub.on("message", (channel, message) => {
    if (channel.startsWith("chat:")) {
      try { chat.get(channel.slice("chat:".length))?.push(JSON.parse(message) as ChatMessage); } catch { /* ignore */ }
      return;
    }
    if (channel.startsWith("events:")) {
      try {
        const m = JSON.parse(message) as { type?: string; ballSeq?: number };
        if (m.type === "commentary" && typeof m.ballSeq === "number") feeds.get(channel.slice("events:".length))?.noteCommentary(m.ballSeq, message);
      } catch { /* the broadcast below still goes out */ }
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
    feeds, hub, chat,
    stop: async () => {
      for (const c of chat.values()) c.stop();
      await hub.drain();
      for (const f of feeds.values()) f.stopPolling();
      clearInterval(keepWatched);
      sub.disconnect();
      flag.disconnect();
    },
  };
}
