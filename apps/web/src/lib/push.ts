import { useEffect, useState } from "react";
import { api } from "./api.js";

/** Which match's alerts TV Sync has paused, so going live can resume exactly those. */
const PAUSED_KEY = "krikbuzz-alerts-paused";
const readPaused = () => { try { return localStorage.getItem(PAUSED_KEY); } catch { return null; } };
const writePaused = (matchId: string | null) => {
  try { if (matchId) localStorage.setItem(PAUSED_KEY, matchId); else localStorage.removeItem(PAUSED_KEY); } catch { /* private mode */ }
};

/** An alert is sent the moment a wicket falls, so a fan watching behind their TV must not get one. */
export function alertStep({ on, delayed, pausedFor, matchId }: { on: boolean; delayed: boolean; pausedFor: string | null; matchId: string }): "pause" | "resume" | "none" {
  if (!on) return "none";
  if (delayed) return "pause";
  return pausedFor === matchId ? "resume" : "none";
}

// iPhones only offer this once the app has been added to the home screen.
const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const current = async () => (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) ?? null;

async function subscribe(matchId: string, token: string, key: string) {
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked for this site in your browser.");
  await navigator.serviceWorker.register("/sw.js");
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await api.pushOn(matchId, token, subscription.toJSON());
}

async function unsubscribe(matchId: string, token: string | null) {
  const subscription = await current();
  if (!subscription) return;
  await subscription.unsubscribe();
  // If this call is lost, the push service reports the address gone and the worker drops it.
  if (token) await api.pushOff(matchId, token, subscription.endpoint).catch(() => {});
}

export function useWicketAlerts(matchId: string, delayed: boolean, token: string | null) {
  const [key, setKey] = useState<string | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    if (!supported()) return;
    api.pushKey().then(({ key }) => setKey(key)).catch(() => {});
    current().then((s) => setOn(!!s && Notification.permission === "granted")).catch(() => {});
  }, []);

  useEffect(() => {
    const step = alertStep({ on, delayed, pausedFor: readPaused(), matchId });
    if (step === "none") return;
    void (async () => {
      const subscription = await current();
      if (!subscription) return;
      try {
        if (!token) throw new Error("signed out");
        if (step === "pause") { writePaused(matchId); await api.pushOff(matchId, token, subscription.endpoint); }
        else { await api.pushOn(matchId, token, subscription.toJSON()); writePaused(null); }
      } catch {
        if (step !== "pause") return; // still marked as paused, so the next visit tries again
        // The server could not be told, so this device stops listening: no alert is better than a spoiler.
        writePaused(null);
        await subscription.unsubscribe();
        setOn(false);
      }
    })();
  }, [on, delayed, matchId, token]);

  async function change(next: boolean) {
    setBusy(true); setProblem("");
    try {
      if (next && key && token) await subscribe(matchId, token, key);
      else { await unsubscribe(matchId, token); writePaused(null); }
      setOn(next);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Couldn’t turn alerts on.");
    } finally { setBusy(false); }
  }

  return { available: !!key, on, busy, problem, change };
}
