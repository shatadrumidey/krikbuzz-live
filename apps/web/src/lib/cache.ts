import { z } from "zod";
import { ballSchema, type Ball } from "@krikbuzz/shared";

const DB_NAME = "krikbuzz";
const STORE = "balls";
/** A little more than one full match. */
const KEEP = 300;

const saved = z.array(ballSchema);

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = work(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally { db.close(); }
}

/** The last balls this phone saw, so a reload with no signal still shows the score. Any failure just means no cache. */
export async function loadBalls(matchId: string): Promise<Ball[]> {
  try {
    const parsed = saved.safeParse(await run("readonly", (s) => s.get(matchId)));
    return parsed.success ? parsed.data : [];
  } catch { return []; }
}

export async function saveBalls(matchId: string, balls: Ball[]): Promise<void> {
  try { await run("readwrite", (s) => s.put(balls.slice(-KEEP), matchId)); } catch { /* storage full or blocked */ }
}
