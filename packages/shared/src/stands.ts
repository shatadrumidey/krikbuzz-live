import { z } from "zod";

/** One byte per seat per ball: 0 empty, 1 to 253 the delay in 8 ms steps, 254 arrived later, 255 never arrived. */
export const STEP_MS = 8;
export const EMPTY = 0;
export const LATER = 254;
export const LOST = 255;
export const MAX_STEP = 253;
export const SEATS_PER_HALF_MAX = 10_000;

/** The real wave takes about a tenth of a second, so the page plays it 10 times slower. */
export const SLOW_MOTION = 10;
export const SLOT_MS = 4000;
const SLOT_TAIL_MS = 200;

export const encodeDelay = (ms: number): number => Math.min(MAX_STEP, Math.max(1, Math.round(ms / STEP_MS)));
export const delayMsOf = (byte: number): number => byte * STEP_MS;
/** When a seat lights, counted from the start of its ball's slot. */
export const litAtMs = (byte: number): number => Math.min(byte * STEP_MS * SLOW_MOTION, SLOT_MS - SLOT_TAIL_MS);

export const standsRunSchema = z.object({
  version: z.literal(1),
  recordedAt: z.string(),
  match: z.string(),
  source: z.object({ fans: z.number().int().nonnegative(), servers: z.number().int().positive(), machine: z.string().optional(), note: z.string().optional() }),
  /** Seats per half: server 1's seats on the left, server 2's on the right. A seat's slot is half * perHalf + seat % 10,000. */
  perHalf: z.number().int().positive().max(SEATS_PER_HALF_MAX),
  balls: z.array(z.object({ seq: z.number().int(), atMs: z.number().int().nonnegative(), seats: z.string() })).min(1),
});
export type StandsRun = z.infer<typeof standsRunSchema>;

export const slotOfSeat = (seat: number, perHalf: number): number | null => {
  const half = seat >= SEATS_PER_HALF_MAX ? 1 : 0;
  const local = seat - half * SEATS_PER_HALF_MAX;
  return local < perHalf ? half * perHalf + local : null;
};

export function encodeSeats(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function decodeSeats(text: string, perHalf: number): Uint8Array {
  const raw = atob(text);
  if (raw.length !== perHalf * 2) throw new Error(`a ball holds ${raw.length} seats, expected ${perHalf * 2}`);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export type BallStats = { connected: number; reconnecting: number; lost: number; p99Ms: number | null };

/** The numbers the page prints for one ball, taken from the bytes themselves. */
export function ballStats(bytes: Uint8Array): BallStats {
  const counts = new Uint32Array(MAX_STEP + 1);
  let connected = 0, reconnecting = 0, lost = 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    if (b === EMPTY) continue;
    if (b === LATER) reconnecting++;
    else if (b === LOST) lost++;
    else { connected++; counts[b]!++; }
  }
  let p99Ms: number | null = null;
  if (connected) {
    const target = Math.ceil(connected * 0.99);
    let seen = 0;
    for (let b = 1; b <= MAX_STEP; b++) { seen += counts[b]!; if (seen >= target) { p99Ms = delayMsOf(b); break; } }
  }
  return { connected, reconnecting, lost, p99Ms };
}

/** Seats of one ball in the order they light: smallest delay first. Counting sort, so it costs one pass. */
export function lightOrder(bytes: Uint8Array): Uint32Array {
  const counts = new Uint32Array(MAX_STEP + 2);
  for (let i = 0; i < bytes.length; i++) { const b = bytes[i]!; if (b >= 1 && b <= MAX_STEP) counts[b + 1]!++; }
  for (let b = 1; b < counts.length; b++) counts[b]! += counts[b - 1]!;
  const order = new Uint32Array(counts[counts.length - 1]!);
  for (let i = 0; i < bytes.length; i++) { const b = bytes[i]!; if (b >= 1 && b <= MAX_STEP) order[counts[b]!++] = i; }
  return order;
}

export type SeatLayout = { x: Float32Array; y: Float32Array; width: number; height: number };

const PITCH = 0.3;

/**
 * Seats fill rings of an oval around a pitch, lowest seat on the innermost ring. Server 1's seats take the left half and
 * server 2's the right, so one server stopping darkens one side. Positions are in a width x height box.
 */
export function seatLayout(perHalf: number, width: number, height: number): SeatLayout {
  const x = new Float32Array(perHalf * 2);
  const y = new Float32Array(perHalf * 2);
  const rings = Math.max(1, Math.round(Math.sqrt(perHalf / 3)));
  const scales = Array.from({ length: rings }, (_, k) => PITCH + (1 - PITCH - 0.02) * ((k + 0.5) / rings));
  const total = scales.reduce((a, b) => a + b, 0);
  const cx = width / 2, cy = height / 2, a = width / 2, b = height / 2;
  for (let half = 0; half < 2; half++) {
    let placed = 0;
    scales.forEach((s, k) => {
      const share = k === rings - 1 ? perHalf - placed : Math.min(perHalf - placed, Math.round((perHalf * s) / total));
      for (let j = 0; j < share; j++) {
        const t = (j + 0.5) / share;
        const angle = half === 0 ? Math.PI / 2 + t * Math.PI : -Math.PI / 2 + t * Math.PI;
        const slot = half * perHalf + placed + j;
        x[slot] = cx + Math.cos(angle) * a * s;
        y[slot] = cy - Math.sin(angle) * b * s;
      }
      placed += share;
    });
  }
  return { x, y, width, height };
}
