import { useEffect, useState } from "react";
import { api } from "./api.js";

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

export function useWicketAlerts(matchId: string) {
  const [key, setKey] = useState<string | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    if (!supported()) return;
    api.pushKey().then(({ key }) => setKey(key)).catch(() => {});
    current().then((s) => setOn(!!s && Notification.permission === "granted")).catch(() => {});
  }, []);

  async function change(next: boolean, token: string | null) {
    setBusy(true); setProblem("");
    try {
      if (next && key && token) await subscribe(matchId, token, key);
      else await unsubscribe(matchId, token);
      setOn(next);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Couldn’t turn alerts on.");
    } finally { setBusy(false); }
  }

  return { available: !!key, on, busy, problem, change };
}
