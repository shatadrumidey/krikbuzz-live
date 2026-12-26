import { useEffect, useState } from "react";
import { LiveConnection, LiveStore, ServerClock, type ConnectionStatus, type LiveState, type OpenSocket } from "@krikbuzz/client-core";
import { api } from "./api.js";
import { loadBalls, saveBalls } from "./cache.js";

/** Older saved balls are not replayed from: the server sends a new fan's usual start instead of hours of play. */
const RESUME_WITHIN_MS = 10 * 60_000;
const RENDER_EVERY_MS = 30;
const SAVE_EVERY_MS = 5000;

const openSocket: OpenSocket = (url, h) => {
  const ws = new WebSocket(url);
  ws.onopen = () => h.open();
  ws.onmessage = (e) => { if (typeof e.data === "string") h.message(e.data); };
  ws.onclose = (e) => h.close(e.code);
  return { send: (text) => { if (ws.readyState === WebSocket.OPEN) ws.send(text); }, close: (code) => ws.close(code) };
};

export type Live = {
  state: LiveState;
  status: ConnectionStatus;
  online: boolean;
  store: LiveStore | null;
  clock: ServerClock | null;
  conn: LiveConnection | null;
};

const EMPTY: LiveState = {
  balls: [], commentary: {}, chat: [], chatHidden: 0, leaders: null, overResults: [], summaries: [], recaps: [], missed: null, delayMs: 0,
};

/** One match, live. Everything returned in `state` has passed the TV Sync gate. */
export function useLive(matchId: string, delayMs: number): Live {
  const [live, setLive] = useState<Live>(() => ({ state: EMPTY, status: "connecting", online: navigator.onLine, store: null, clock: null, conn: null }));
  const [startDelay] = useState(delayMs);

  useEffect(() => {
    let stopped = false;
    let cleanup = () => {};
    void (async () => {
      const cached = await loadBalls(matchId);
      if (stopped) return;

      const clock = new ServerClock();
      const store = new LiveStore(clock);
      store.setDelay(startDelay);
      const last = cached[cached.length - 1];
      const recent = last !== undefined && Date.now() - Date.parse(last.bowledAt) < RESUME_WITHIN_MS;
      if (recent || !navigator.onLine) for (const b of cached) store.receive(b);

      const conn = new LiveConnection({
        endpoint: `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`,
        matchId, store, clock, open: openSocket, ...(recent ? { since: last.seq } : {}),
      });

      let pending: ReturnType<typeof setTimeout> | null = null;
      const publish = () => {
        pending ??= setTimeout(() => {
          pending = null;
          setLive({ state: store.state, status: conn.status, online: navigator.onLine, store, clock, conn });
        }, RENDER_EVERY_MS);
      };
      let savedSeq = 0;
      const save = () => {
        const balls = store.state.balls;
        const newest = balls[balls.length - 1];
        if (!newest || newest.seq === savedSeq) return;
        savedSeq = newest.seq;
        void saveBalls(matchId, balls);
      };
      const wake = () => { conn.nudge(); publish(); };
      const hidden = () => { if (document.visibilityState === "hidden") save(); else wake(); };

      let wasLive = false;
      const offStore = store.subscribe(publish);
      const offConn = conn.subscribe(() => {
        // Summaries of innings that ended before we joined are not replayed on the socket.
        if (conn.status === "live" && !wasLive) {
          api.summaries(matchId).then((r) => { if (!stopped) for (const s of r.summaries) store.receive(s); }, () => {});
        }
        wasLive = conn.status === "live";
        publish();
      });
      const saver = setInterval(save, SAVE_EVERY_MS);
      window.addEventListener("online", wake);
      window.addEventListener("offline", publish);
      document.addEventListener("visibilitychange", hidden);
      conn.start();
      publish();

      cleanup = () => {
        save();
        conn.stop();
        store.stop();
        offStore();
        offConn();
        clearInterval(saver);
        if (pending) clearTimeout(pending);
        window.removeEventListener("online", wake);
        window.removeEventListener("offline", publish);
        document.removeEventListener("visibilitychange", hidden);
      };
    })();
    return () => { stopped = true; cleanup(); };
  }, [matchId, startDelay]);

  return live;
}
