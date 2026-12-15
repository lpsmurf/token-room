import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("daily brief workflow", () => {
  const wf = read(".github/workflows/daily-brief.yml");

  it("never lets .gitignore hide a generated report", () => {
    const rules = read(".gitignore")
      .split("\n")
      .filter((l) => l.includes("token-room/reports") && !l.startsWith("!"));
    expect(rules).toEqual([]);
    expect(wf).toContain("git add -f apps/token-room/reports");
  });

  it("makes the branch name unique per run attempt", () => {
    expect(wf).toMatch(/branch="[^"]*\$\{GITHUB_RUN_ID\}-\$\{GITHUB_RUN_ATTEMPT\}"/);
  });

  it("runs the CI checks after generating briefs and before committing them", () => {
    const build = wf.indexOf("cli daily");
    const reports = wf.indexOf("validate-reports");
    const stage = wf.indexOf("git add -f");
    const validate = wf.indexOf("pnpm lint");
    const commit = wf.indexOf("git commit");
    const open = wf.indexOf("gh pr create");
    expect(build).toBeGreaterThan(-1);
    expect(reports).toBeGreaterThan(build);
    expect(reports).toBeLessThan(validate);
    expect(reports).toBeLessThan(stage);
    expect(validate).toBeGreaterThan(build);
    for (const c of ["pnpm typecheck", "pnpm test", "pnpm check:boundary", "pnpm build"]) {
      expect(wf.indexOf(c)).toBeGreaterThan(validate);
      expect(wf.indexOf(c)).toBeLessThan(commit);
    }
    expect(commit).toBeLessThan(open);
  });
});
