import { Redis } from "ioredis";
import { REDIS_URL } from "../config.js";

export const redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 2, enableOfflineQueue: false, lazyConnect: false });
redis.on("error", () => {});
