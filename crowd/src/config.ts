/** The fan mix. These shares are assumptions from the plan; they are printed beside every result. */
export const SHARES: Record<string, number> = {
  steady: 0.45,
  rusher: 0.2,
  tunnel: 0.12,
  lastsecond: 0.1,
  chatter: 0.08,
  slowphone: 0.04,
  troll: 0.01,
};

export const DEFAULTS = {
  url: "http://localhost:3001",
  match: "lab",
  fans: 50,
  minutes: 3,
  rampPerSecond: 200,
  seed: 1,
  mode: "uniform" as "uniform" | "match-day",
  graceMs: 4000,
};

/** A run is not trusted if the crowd tool's own event loop stalls this long (99th percentile). */
export const LOOP_DELAY_LIMIT_MS = 50;
export const HISTOGRAM_MAX_MS = 20_000;
export const NOT_LIVE = 0xffff;
