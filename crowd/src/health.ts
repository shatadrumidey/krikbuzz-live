import { monitorEventLoopDelay } from "node:perf_hooks";
import { LOOP_DELAY_LIMIT_MS } from "./config.js";

/** The crowd tool measures its own event loop. If it stalls, the delays it reports belong to the tool, not the server. */
export function watchLoop() {
  const h = monitorEventLoopDelay({ resolution: 10 });
  h.enable();
  return {
    stop(): { p50: number; p99: number; max: number; healthy: boolean; cpuPercent: number } {
      h.disable();
      const p99 = h.percentile(99) / 1e6;
      return { p50: h.percentile(50) / 1e6, p99, max: h.max / 1e6, healthy: p99 <= LOOP_DELAY_LIMIT_MS, cpuPercent: NaN };
    },
  };
}
