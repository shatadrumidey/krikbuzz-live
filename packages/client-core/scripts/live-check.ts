import { WebSocket } from "ws";
import { serverMessageSchema } from "@krikbuzz/shared";
import { LiveStore, ServerClock, chipLabel } from "../src/index.js";

// Usage: pnpm --filter @krikbuzz/client-core live-check [--url http://localhost:3001] [--seconds 60]
const arg = (n: string, f: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1]! : f; };
const URL_ = arg("url", "http://localhost:3001");
const SECONDS = Number(arg("seconds", "60"));

const clock = new ServerClock();
const mk = () => new LiveStore(clock);
const live = mk(), phone = mk(), tv = mk();
const stores = [live, phone, tv];
const shown: Record<string, Map<number, number>> = { live: new Map(), phone: new Map(), tv: new Map() };
const watch = (name: string, s: LiveStore) => s.subscribe(() => {
  for (const b of s.state.balls) if (!shown[name]!.has(b.seq)) shown[name]!.set(b.seq, Date.now() + clock.offset);
});
watch("live", live); watch("phone", phone); watch("tv", tv);

const ws = new WebSocket(`${URL_.replace(/^http/, "ws")}/ws?matchId=demo&since=0`);
const pending = new Map<number, number>();
ws.on("message", (d) => {
  const msg = serverMessageSchema.safeParse(JSON.parse(d.toString()));
  if (!msg.success) return;
  if (msg.data.type === "pong") { clock.addPong(msg.data.serverTime, msg.data.t, Date.now()); return; }
  for (const s of stores) s.receive(msg.data);
});
await new Promise<void>((r) => ws.once("open", () => r()));
for (let i = 0; i < 6; i++) { ws.send(JSON.stringify({ type: "ping", t: Date.now() })); await new Promise((r) => setTimeout(r, 100)); }
void pending;

console.log(`Collecting for 15 s before syncing...`);
await new Promise((r) => setTimeout(r, 15_000));
// Pretend the TV shows the ball bowled about 10 s ago.
const all = live.state.balls;
const target = all[all.length - 5]!;
const a = phone.syncToTv(target.overLabel);
const b = tv.syncToTv(target.overLabel);
const wrong = phone.syncToTv("19.9");
console.log(`Phone sync to ${target.overLabel}:`, a, `| /tv:`, b, `| wrong over:`, wrong.ok ? "accepted?!" : wrong.message);
if (!a.ok || !b.ok) process.exit(1);
console.log(`Chip: "${chipLabel(phone.delayMs)}"`);
await new Promise((r) => setTimeout(r, SECONDS * 1000));

const gaps: number[] = [];
const sameMoment: number[] = [];
const early: number[] = [];
for (const [seq, tLive] of shown.live!) {
  const tPhone = shown.phone!.get(seq), tTv = shown.tv!.get(seq);
  if (tPhone === undefined || tTv === undefined || tLive < Date.now() - SECONDS * 1000) continue;
  gaps.push(tPhone - tLive);
  sameMoment.push(Math.abs(tPhone - tTv));
  if (tPhone - tLive < phone.delayMs - 150) early.push(seq);
}
const max = (xs: number[]) => Math.max(...xs);
console.log(`Balls compared: ${gaps.length}. Phone shown after live by ${Math.min(...gaps)}..${max(gaps)} ms (delay ${phone.delayMs} ms). Phone vs /tv apart by at most ${max(sameMoment)} ms. Shown early: ${early.length}.`);
console.log(early.length === 0 && max(sameMoment) < 100 ? "PASS" : "FAIL");
ws.close();
process.exit(early.length === 0 && max(sameMoment) < 100 ? 0 : 1);
