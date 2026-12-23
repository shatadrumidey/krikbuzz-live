import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SECRET = /planned_(matches|balls)|plannedBalls|plannedMatches|plannedId|planned_id/;
const here = import.meta.dirname;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".ts") ? [p] : [];
  });
}

describe("planned matches stay private", () => {
  it("no server code reads the planned tables or the planned id", () => {
    const hits = files(here).filter((f) => !f.endsWith("noleak.test.ts") && SECRET.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
});
