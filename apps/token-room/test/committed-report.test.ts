import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reportHash } from "../lib/anchor";
import type { Brief } from "../lib/brief";
import { listDates, listMints, readReport } from "../lib/server/store";
import { validateReports } from "../lib/server/validate";

const REPORTS = join(import.meta.dirname, "..", "reports");

// Smoke test for the committed live report (JUP, built from real CoinGecko data). It checks
// shape and integrity only, never market values, so it stays true as the data ages.
describe("committed live report", () => {
  it("validates and is stored under its own hash", () => {
    expect(validateReports(REPORTS)).toMatchObject({ problems: [] });
    expect(validateReports(REPORTS).reports).toBeGreaterThanOrEqual(1);
  });

  it("cites CoinGecko for every figure and carries a hash", () => {
    const mint = listMints(REPORTS)[0] as string;
    const date = listDates(mint, REPORTS)[0] as string;
    const brief = readReport(mint, date, undefined, REPORTS) as Brief;
    expect(brief).toBeDefined();
    expect(reportHash(brief)).toMatch(/^[0-9a-f]{64}$/);
    for (const f of Object.values(brief.figures))
      expect(f.figure.sources.length).toBeGreaterThan(0);
    expect(brief.attribution.text).toMatch(/CoinGecko/);
  });
});
