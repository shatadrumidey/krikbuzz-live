export const PORT = Number(process.env.PORT ?? 3001);
export const SERVER_NAME = process.env.SERVER_NAME ?? "server-1";
export const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://krikbuzz:krikbuzz@localhost:5432/krikbuzz";
export const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";
export const JWT_SECRET = process.env.JWT_SECRET ?? "dev-only-secret-change-me";
export const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
export const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
export const ALLOW_SERVER_STOP = process.env.ALLOW_SERVER_STOP === "true";
