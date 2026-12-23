import { PORT } from "./config.js";
import { buildApp } from "./app.js";
import { ensureAdmin } from "./auth/users.js";
import { db } from "./db/client.js";
import { startLive } from "./realtime/live.js";

const SHUTDOWN_MS = 5000;

const log = (m: string) => console.log(m);
const live = await startLive(db, log);
const app = await buildApp({ live });
await ensureAdmin(app.log);
await app.listen({ port: PORT, host: "0.0.0.0" });
live.hub.listen(app.server);

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    setTimeout(() => process.exit(0), SHUTDOWN_MS).unref();
    await live.stop();
    await app.close();
    process.exit(0);
  });
}
