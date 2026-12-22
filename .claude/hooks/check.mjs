import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

let input = {};
try {
  input = JSON.parse(readFileSync(0, "utf8") || "{}");
} catch {}
if (input.stop_hook_active) process.exit(0);

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
if (!existsSync(join(root, "package.json"))) process.exit(0);

const run = spawnSync("pnpm", ["-s", "check"], { cwd: root, encoding: "utf8", shell: true });
if (run.status !== 0) {
  const out = `${run.stdout ?? ""}${run.stderr ?? ""}`.split("\n").slice(-40).join("\n");
  process.stderr.write(out);
  process.exit(2);
}
process.exit(0);
