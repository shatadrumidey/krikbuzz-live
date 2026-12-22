import { PORT } from "./config.js";
import { buildApp } from "./app.js";

const app = await buildApp();
await app.listen({ port: PORT, host: "0.0.0.0" });
