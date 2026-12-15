import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { reportHash } from "../lib/anchor";
import { ATTRIBUTION } from "../lib/attribution";
import type { Brief } from "../lib/brief";
import { saveReport } from "../lib/server/save";
import {
  listDates,
  listMints,
  readAnchor,
  readReport,
  resolveDate,
  writeAnchor,
} from "../lib/server/store";

const MINT = "MintMintMintMintMintMintMintMintMintMintMint";
const SIG = "5".repeat(88);
const brief = (asOf: string) =>
  ({
    version: 1,
    mint: MINT,
    asOf,
    sections: [],
    figures: {},
    narrativeTemplate: "n",
    attribution: ATTRIBUTION,
    narrative: "n",
    narrativeSource: "template",
    callLog: [],
  }) as Brief;

describe("report store", () => {
  it("saves by date, lists newest first and reads anchors", () => {
    const dir = mkdtempSync(join(tmpdir(), "tr-"));
    saveReport(brief("2026-12-11T07:00:00Z"), dir);
    saveReport(brief("2026-12-12T07:00:00Z"), dir);
    const h = reportHash(brief("2026-12-12T07:00:00Z"));
    writeAnchor(MINT, "2026-12-12", h, SIG, dir);
    expect(listMints(dir)).toEqual([MINT]);
    expect(listDates(MINT, dir)).toEqual(["2026-12-12", "2026-12-11"]);
    expect(resolveDate(MINT, undefined, dir)).toBe("2026-12-12");
    expect(resolveDate(MINT, "2026-01-01", dir)).toBeUndefined();
    expect(readReport(MINT, "2026-12-11", undefined, dir)?.asOf).toBe("2026-12-11T07:00:00Z");
    expect(readAnchor(MINT, "2026-12-12", h, dir)).toEqual({ signature: SIG, reportHash: h });
    expect(readAnchor(MINT, "2026-12-12", "0".repeat(64), dir)).toBeUndefined();
  });

  it("rejects path tricks", () => {
    expect(readReport("../etc", "2026-12-12")).toBeUndefined();
    expect(readReport(MINT, "../../x")).toBeUndefined();
    expect(listDates("../")).toEqual([]);
  });
});

describe("REPORTS_DIR", () => {
  it("moves the whole store when the env var is set", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tr-env-"));
    process.env.REPORTS_DIR = dir;
    try {
      vi.resetModules();
      const store = await import("../lib/server/store");
      expect(store.REPORTS_DIR).toBe(dir);
    } finally {
      delete process.env.REPORTS_DIR;
      vi.resetModules();
    }
  });
});
