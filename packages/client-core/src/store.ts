import type { Ball, ChatMessage, ServerMessage } from "@krikbuzz/shared";
import { type Missed, summarizeMissed } from "./catchup.js";
import type { ServerClock } from "./clock.js";
import { Gate, type Timers } from "./gate.js";
import { type SyncResult, nudge, syncFromOver } from "./tvsync.js";

type Leaders = Extract<ServerMessage, { type: "leaderboard" }>["leaders"];
type OverResult = Extract<ServerMessage, { type: "over_result" }>;
type Summary = Extract<ServerMessage, { type: "summary" }>;
type Recap = Extract<ServerMessage, { type: "recap" }>;

/** Everything the screen, the page title and notifications may show. It only ever holds what the gate has released. */
export type LiveState = {
  balls: Ball[];
  commentary: Record<number, string>;
  chat: ChatMessage[];
  chatHidden: number;
  leaders: Leaders | null;
  overResults: OverResult[];
  summaries: Summary[];
  recaps: Recap[];
  missed: Missed | null;
  delayMs: number;
};

type Item =
  | { kind: "ball"; ball: Ball }
  | { kind: "commentary"; seq: number; text: string }
  | { kind: "over_result"; msg: OverResult }
  | { kind: "leaderboard"; leaders: Leaders }
  | { kind: "summary"; msg: Summary }
  | { kind: "recap"; msg: Recap }
  | { kind: "chat"; message: ChatMessage }
  | { kind: "chat_hidden"; n: number };

const RANK = { ball: 0, commentary: 1, over_result: 2, leaderboard: 3, summary: 4, recap: 5, chat: 6, chat_hidden: 6 } as const;
const CHAT_KEPT = 100;

const empty = (): LiveState => ({
  balls: [], commentary: {}, chat: [], chatHidden: 0, leaders: null, overResults: [], summaries: [], recaps: [], missed: null, delayMs: 0,
});

/**
 * The phone's store. Server messages go in, and one gate decides when each becomes visible.
 * `known` (everything received) is private: only TV Sync's "which over is on your TV?" looks at it.
 */
export class LiveStore {
  state: LiveState = empty();
  private known: Ball[] = [];
  private lastKnownSeq = 0;
  private replay: { from: number; cutoff: number; balls: Ball[] } | null = null;
  private gate: Gate<Item>;
  private listeners = new Set<() => void>();

  constructor(private clock: Pick<ServerClock, "now" | "addWelcome" | "addPong">, timers?: Timers) {
    this.gate = new Gate<Item>(() => clock.now(), (item) => this.show(item), timers);
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** A parsed message from the socket. */
  receive(msg: ServerMessage): void {
    const now = this.clock.now();
    switch (msg.type) {
      case "welcome":
        this.clock.addWelcome(msg.serverTime);
        this.replay = this.lastKnownSeq > 0 && msg.latestSeq > this.lastKnownSeq ? { from: this.lastKnownSeq, cutoff: msg.latestSeq, balls: [] } : null;
        return;
      case "pong":
        return;
      case "ball":
        if (msg.seq <= this.lastKnownSeq) return;
        this.lastKnownSeq = msg.seq;
        this.known.push(msg);
        this.gate.push(Date.parse(msg.bowledAt), { kind: "ball", ball: msg }, RANK.ball);
        return;
      case "commentary":
        this.gate.push(msg.at ?? now, { kind: "commentary", seq: msg.ballSeq, text: msg.text }, RANK.commentary);
        return;
      case "over_result":
        this.gate.push(msg.at ?? now, { kind: "over_result", msg }, RANK.over_result);
        return;
      case "leaderboard":
        this.gate.push(msg.at ?? now, { kind: "leaderboard", leaders: msg.leaders }, RANK.leaderboard);
        return;
      case "summary":
        this.gate.push(msg.at ?? now, { kind: "summary", msg }, RANK.summary);
        return;
      case "recap":
        this.gate.push(msg.at, { kind: "recap", msg }, RANK.recap);
        return;
      case "chat_batch": {
        let latest = 0;
        for (const m of msg.messages) {
          const at = Date.parse(m.createdAt);
          latest = Math.max(latest, at);
          this.gate.push(at, { kind: "chat", message: m }, RANK.chat);
        }
        if (msg.hidden > 0) this.gate.push(latest || now, { kind: "chat_hidden", n: msg.hidden }, RANK.chat_hidden);
        return;
      }
    }
  }

  get delayMs(): number { return this.gate.delayMs; }

  setDelay(ms: number): void {
    this.gate.setDelay(ms);
    this.state = { ...this.state, delayMs: this.gate.delayMs };
    this.emit();
  }

  nudge(direction: 1 | -1): void { this.setDelay(nudge(this.gate.delayMs, direction)); }

  /** "What over is your TV showing?" On success the delay is set; on failure nothing changes and nothing is revealed. */
  syncToTv(text: string): SyncResult {
    const r = syncFromOver(text, this.known, this.clock.now());
    if (r.ok) this.setDelay(r.delayMs);
    return r;
  }

  goLive(): void { this.setDelay(0); }

  dismissMissed(): void {
    this.state = { ...this.state, missed: null };
    this.emit();
  }

  stop(): void { this.gate.stop(); }

  private show(item: Item): void {
    const s = this.state;
    switch (item.kind) {
      case "ball": {
        const b = item.ball;
        let missed = s.missed;
        const r = this.replay;
        if (r && b.seq > r.from && b.seq <= r.cutoff) {
          r.balls.push(b);
          if (b.seq === r.cutoff) { missed = summarizeMissed(r.balls); this.replay = null; }
        }
        this.state = { ...s, balls: [...s.balls, b], missed };
        break;
      }
      case "commentary": this.state = { ...s, commentary: { ...s.commentary, [item.seq]: item.text } }; break;
      case "over_result": this.state = { ...s, overResults: [...s.overResults, item.msg] }; break;
      case "leaderboard": this.state = { ...s, leaders: item.leaders }; break;
      case "summary": this.state = { ...s, summaries: [...s.summaries, item.msg] }; break;
      case "recap": this.state = { ...s, recaps: [...s.recaps, item.msg] }; break;
      case "chat": this.state = { ...s, chat: [...s.chat, item.message].slice(-CHAT_KEPT) }; break;
      case "chat_hidden": this.state = { ...s, chatHidden: s.chatHidden + item.n }; break;
    }
    this.emit();
  }

  private emit(): void { for (const l of this.listeners) l(); }
}
