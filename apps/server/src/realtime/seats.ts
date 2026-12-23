import { createHmac, timingSafeEqual } from "node:crypto";
import { SEATS_PER_SERVER } from "@krikbuzz/shared";
import { JWT_SECRET } from "../config.js";

const sign = (seat: number) => createHmac("sha256", JWT_SECRET).update(`seat:${seat}`).digest("base64url").slice(0, 22);
export const makeSeatKey = (seat: number) => `${seat}.${sign(seat)}`;

export function readSeatKey(key: string | null | undefined): number | null {
  if (!key) return null;
  const [seatStr, mac] = key.split(".");
  const seat = Number(seatStr);
  if (!Number.isInteger(seat) || seat < 0 || !mac) return null;
  const want = Buffer.from(sign(seat));
  const got = Buffer.from(mac);
  return want.length === got.length && timingSafeEqual(want, got) ? seat : null;
}

/** Lowest free seat first, inside this server's block of 10,000. */
export class SeatBook {
  private used = new Uint8Array(SEATS_PER_SERVER);
  private hint = 0;
  count = 0;
  constructor(readonly base: number) {}

  take(preferred: number | null): number {
    const local = preferred === null ? -1 : preferred - this.base;
    if (local >= 0 && local < SEATS_PER_SERVER && !this.used[local]) {
      this.used[local] = 1; this.count++;
      return preferred!;
    }
    if (preferred !== null && (local < 0 || local >= SEATS_PER_SERVER)) return preferred; // a seat from the other server
    while (this.hint < SEATS_PER_SERVER && this.used[this.hint]) this.hint++;
    if (this.hint >= SEATS_PER_SERVER) return -1;
    this.used[this.hint] = 1; this.count++;
    return this.base + this.hint++;
  }

  release(seat: number): void {
    const local = seat - this.base;
    if (local < 0 || local >= SEATS_PER_SERVER || !this.used[local]) return;
    this.used[local] = 0; this.count--;
    if (local < this.hint) this.hint = local;
  }
}
