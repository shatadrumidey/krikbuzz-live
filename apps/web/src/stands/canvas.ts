import { EMPTY, LATER, LOST, SLOT_MS, lightOrder, litAtMs, seatLayout } from "@krikbuzz/shared/stands";
import type { RunView } from "./playback.js";

export const COLOURS = { night: "#0E1512", lit: "#A9EBC0", dim: "#43524A", empty: "#17211B", later: "#2A332E", missed: "#B3202C" } as const;
const ASPECT = 0.6;

/** One canvas, one dot per seat. Only the seats that change are painted, so a wave costs a few hundred small rectangles a frame. */
export class StandsCanvas {
  private ctx: CanvasRenderingContext2D;
  private x: Float32Array = new Float32Array(0);
  private y: Float32Array = new Float32Array(0);
  private size = 1;
  private bytes: Uint8Array = new Uint8Array(0);
  private order: Uint32Array = new Uint32Array(0);
  private next = 0;
  private ball = -1;
  private lastInSlot = SLOT_MS;
  private lastWave = false;
  frameMs = 0;

  constructor(private canvas: HTMLCanvasElement, private view: RunView) {
    this.ctx = canvas.getContext("2d", { alpha: false })!;
  }

  /** Call when the page width changes. Seat positions are worked out once per size, not per frame. */
  resize(cssWidth: number, dpr: number): void {
    const w = Math.max(240, Math.floor(cssWidth)), h = Math.floor(w * ASPECT);
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const margin = 6;
    const l = seatLayout(this.view.run.perHalf, w - margin * 2, h - margin * 2);
    this.x = l.x.map((v) => v + margin);
    this.y = l.y.map((v) => v + margin);
    const seats = this.view.run.perHalf * 2;
    this.size = Math.max(1, Math.min(4, Math.sqrt((w * h * 0.5) / seats) * 0.55));
    const keep = this.ball;
    this.ball = -1;
    if (keep >= 0) this.show(keep, this.lastInSlot, this.lastWave);
    else this.paintBackground();
  }

  private paintBackground(): void {
    const { ctx } = this;
    ctx.fillStyle = COLOURS.night;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }

  private paintSeats(colour: string, test: (b: number) => boolean): void {
    const { ctx, x, y, size, bytes } = this;
    ctx.fillStyle = colour;
    for (let i = 0; i < bytes.length; i++) if (test(bytes[i]!)) ctx.fillRect(x[i]! - size / 2, y[i]! - size / 2, size, size);
  }

  /**
   * Puts ball i on screen. With the wave, every seat goes dim and lights later, each at its own delay times 10.
   * Without it (reduced motion, or a jump), seats are shown in their final state at once.
   */
  show(i: number, inSlotMs: number, wave: boolean): void {
    this.lastInSlot = inSlotMs;
    this.lastWave = wave;
    if (i !== this.ball) {
      const t0 = performance.now();
      this.ball = i;
      this.bytes = this.view.bytes(i);
      this.order = lightOrder(this.bytes);
      this.next = 0;
      this.paintBackground();
      this.paintSeats(COLOURS.empty, (b) => b === EMPTY);
      this.paintSeats(COLOURS.later, (b) => b === LATER);
      this.paintSeats(COLOURS.missed, (b) => b === LOST);
      this.paintSeats(COLOURS.dim, (b) => b >= 1 && b < LATER);
      this.frameMs = performance.now() - t0;
    }
    this.advance(wave ? inSlotMs : Infinity);
  }

  /** Lights every seat whose time has come. */
  advance(inSlotMs: number): void {
    const { order, bytes, ctx, x, y, size } = this;
    if (this.next >= order.length || litAtMs(bytes[order[this.next]!]!) > inSlotMs) return;
    const t0 = performance.now();
    ctx.fillStyle = COLOURS.lit;
    while (this.next < order.length) {
      const seat = order[this.next]!;
      if (litAtMs(bytes[seat]!) > inSlotMs) break;
      ctx.fillRect(x[seat]! - size / 2, y[seat]! - size / 2, size, size);
      this.next++;
    }
    this.frameMs = performance.now() - t0;
  }
}
