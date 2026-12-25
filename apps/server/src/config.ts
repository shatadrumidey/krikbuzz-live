const MIN_SECRET_CHARS = 32;
const MIN_PASSWORD_CHARS = 12;
const PLACEHOLDER = /^(dev-only|change-me)/i;

/** In production a missing or placeholder secret stops the server at start-up, so a forgotten setting cannot go live. */
export function productionProblems(env: Record<string, string | undefined>): string[] {
  if (env.NODE_ENV !== "production") return [];
  const problems: string[] = [];
  const secret = env.JWT_SECRET ?? "";
  if (secret.length < MIN_SECRET_CHARS || PLACEHOLDER.test(secret)) problems.push(`JWT_SECRET must be at least ${MIN_SECRET_CHARS} characters and not a placeholder`);
  const password = env.ADMIN_PASSWORD ?? "";
  if (password.length < MIN_PASSWORD_CHARS || PLACEHOLDER.test(password)) problems.push(`ADMIN_PASSWORD must be at least ${MIN_PASSWORD_CHARS} characters and not a placeholder`);
  if (!env.ADMIN_EMAIL) problems.push("ADMIN_EMAIL is not set");
  return problems;
}
const problems = productionProblems(process.env);
if (problems.length) throw new Error(`Refusing to start: ${problems.join("; ")}`);

export const PORT = Number(process.env.PORT ?? 3001);
export const SERVER_NAME = process.env.SERVER_NAME ?? "server-1";
export const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://krikbuzz:krikbuzz@localhost:5432/krikbuzz";
export const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";
export const JWT_SECRET = process.env.JWT_SECRET ?? "dev-only-secret-change-me";
export const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
export const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
export const ALLOW_SERVER_STOP = process.env.ALLOW_SERVER_STOP === "true";
export const SEAT_BASE = Number(process.env.SEAT_BASE ?? 0);
