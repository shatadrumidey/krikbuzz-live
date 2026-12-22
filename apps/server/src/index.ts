import { PORT } from "./config.js";
import { buildApp } from "./app.js";
import { ensureAdmin } from "./auth/users.js";

const app = await buildApp();
await ensureAdmin(app.log);
await app.listen({ port: PORT, host: "0.0.0.0" });
