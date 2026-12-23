import type { ChatMessage } from "@krikbuzz/shared";

export const CHAT_BATCH_MS = 250;
export const CHAT_BATCH_MAX = 8;

/** Collects chat for 250 ms, then sends at most 8 messages and a count of the rest. Nobody can read 100 a second. */
export class ChatFanout {
  private buffer: ChatMessage[] = [];
  private timer: NodeJS.Timeout | null = null;
  constructor(private send: (json: string) => void, private intervalMs = CHAT_BATCH_MS, private max = CHAT_BATCH_MAX) {}

  push(m: ChatMessage): void {
    this.buffer.push(m);
    if (!this.timer) this.timer = setTimeout(() => this.flush(), this.intervalMs);
  }

  flush(): void {
    this.timer = null;
    const all = this.buffer;
    this.buffer = [];
    if (!all.length) return;
    let shown = all;
    if (all.length > this.max) {
      const step = (all.length - 1) / (this.max - 1);
      shown = Array.from({ length: this.max }, (_, i) => all[Math.round(i * step)]!);
    }
    this.send(JSON.stringify({ type: "chat_batch", messages: shown, hidden: all.length - shown.length }));
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
