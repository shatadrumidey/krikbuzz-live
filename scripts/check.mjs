import { spawn } from "node:child_process";

// Types and tests do not depend on each other, so they run side by side. Every package runs at once.
const jobs = ["typecheck", "test"].map((script) => new Promise((resolve) => {
  const child = spawn("pnpm", ["-r", "--parallel", "--no-bail", script], { stdio: "inherit", shell: process.platform === "win32" });
  child.on("exit", (code) => resolve(code ?? 1));
}));
const codes = await Promise.all(jobs);
process.exit(codes.some((c) => c !== 0) ? 1 : 0);
