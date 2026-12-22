export const TARGET_URL = (process.env.TARGET_URL ?? "http://localhost:3001").replace(/\/$/, "");
export const WS_URL = TARGET_URL.replace(/^http/, "ws");
export const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "admin@example.com";
export const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "change-me";
