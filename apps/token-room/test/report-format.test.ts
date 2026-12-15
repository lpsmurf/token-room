import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ATTRIBUTION } from "../lib/attribution";
import type { Brief } from "../lib/brief";
import { saveReport } from "../lib/server/save";

const root = join(import.meta.dirname, "..", "..", "..");
const reports = join(root, "apps", "token-room", "reports");
const MINT = "MintMintMintMintMintMintMintMintMintMintMint";
const brief = {
  version: 1,
  mint: MINT,
  asOf: "2026-12-12T07:00:00Z",
  sections: [],
  figures: {},
  narrativeTemplate: "n",
  attribution: ATTRIBUTION,
  narrative: "n",
  narrativeSource: "template",
  callLog: [1, 2, 3] as unknown[],
} as unknown as Brief;

const biome = (file: string) =>
  spawnSync("pnpm", ["exec", "biome", "check", "--no-errors-on-unmatched", file], {
    cwd: root,
    encoding: "utf8",
  });

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("saved reports and the repo formatter", () => {
  it("a saved report is never linted: the generated store is excluded from Biome", () => {
    const dir = mkdtempSync(join(reports, "tmp-"));
    dirs.push(dir);
    const file = saveReport(brief, dir);
    const r = biome(file);
    expect(r.status, r.stdout + r.stderr).toBe(0);
  });

  it("control: the same output outside the store does fail the formatter", () => {
    const dir = mkdtempSync(join(root, "apps", "token-room", "tmp-"));
    dirs.push(dir);
    const file = saveReport(brief, dir);
    expect(biome(file).status).not.toBe(0);
  });
});
