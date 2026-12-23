export const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://krikbuzz:krikbuzz@localhost:5432/krikbuzz";
export const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";
export const BALL_INTERVAL_MS = 2500;
export const LEADER_LOCK_KEY = 727_001;
export const LEADER_POLL_MS = 1000;
export const LEADER_HEARTBEAT_MS = 1000;
export const LAB_MAX_MS = 20 * 60 * 1000;
export const CONTROL_POLL_MS = 1000;
