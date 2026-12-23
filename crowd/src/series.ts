/** A growing typed array. 10,000 fans each keep their own, so no boxed numbers. */
export class Int32Series {
  private data: Int32Array;
  length = 0;
  constructor(cap = 64) { this.data = new Int32Array(cap); }
  push(v: number): void {
    if (this.length === this.data.length) { const next = new Int32Array(this.data.length * 2); next.set(this.data); this.data = next; }
    this.data[this.length++] = v;
  }
  at(i: number): number { return this.data[i]!; }
  get last(): number { return this.length ? this.data[this.length - 1]! : 0; }
}

export class Uint16Series {
  private data: Uint16Array;
  length = 0;
  constructor(cap = 64) { this.data = new Uint16Array(cap); }
  push(v: number): void {
    if (this.length === this.data.length) { const next = new Uint16Array(this.data.length * 2); next.set(this.data); this.data = next; }
    this.data[this.length++] = v;
  }
  at(i: number): number { return this.data[i]!; }
}

/** Counts delays in 1 ms buckets, so any percentile costs one pass over 20,000 numbers. */
export class Histogram {
  private counts: Uint32Array;
  total = 0;
  max = 0;
  constructor(private limit: number) { this.counts = new Uint32Array(limit + 1); }
  add(ms: number): void {
    const v = ms < 0 ? 0 : ms > this.limit ? this.limit : Math.round(ms);
    this.counts[v]!++;
    this.total++;
    if (ms > this.max) this.max = ms;
  }
  percentile(p: number): number {
    if (!this.total) return NaN;
    const target = Math.ceil((p / 100) * this.total);
    let seen = 0;
    for (let i = 0; i < this.counts.length; i++) { seen += this.counts[i]!; if (seen >= target) return i; }
    return this.limit;
  }
}
