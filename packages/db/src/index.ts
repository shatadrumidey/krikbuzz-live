import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.js";

export * from "./schema.js";
export { schema };

export function connect(url: string, max = 10) {
  const sql = postgres(url, { max });
  return { sql, db: drizzle(sql, { schema }) };
}
export type Db = ReturnType<typeof connect>["db"];
