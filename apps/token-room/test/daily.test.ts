import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CoinGeckoClient } from "@long-tail/core/server";
import { describe, expect, it } from "vitest";
import { ATTRIBUTION } from "../lib/attribution";
import type { Brief } from "../lib/brief";
import { readWatchlist, runDaily, summarize } from "../lib/server/daily";

const GOOD = "xtRPEK7fnVFHyKkGQAAD54EseJGgPzhb2UrMueEp1eC";
const BAD = "9eUjDyf2w3etQ9Fd4NAhWrjCKXWTdvmw3DANs5FQeV7J";

const brief = (mint: string) =>
  ({
    version: 1,
    mint,
    asOf: "2026-12-13T07:00:00Z",
    sections: [
      { title: "Price", status: "ok" },
      { title: "Holders", status: "unavailable" },
    ],
    figures: {},
    narrativeTemplate: "n",
    attribution: ATTRIBUTION,
    narrative: "n",
    narrativeSource: "template",
    callLog: [],
  }) as unknown as Brief;

const deps = (dir: string) => ({
  client: {} as CoinGeckoClient,
  rpc: { rpcUrl: "http://rpc.test" },
  dir,
  build: async (mint: string) => {
    if (mint === BAD) throw new Error("pool not found");
    return brief(mint);
  },
});

describe("daily brief", () => {
  it("reads unique valid mints from the watchlist", () => {
    const dir = mkdtempSync(join(tmpdir(), "tr-wl-"));
    const path = join(dir, "watchlist.json");
    writeFileSync(path, JSON.stringify({ mints: [GOOD, GOOD, "nope", 42, BAD] }));
    expect(readWatchlist(path)).toEqual([GOOD, BAD]);
    writeFileSync(path, "{}");
    expect(readWatchlist(path)).toEqual([]);
  });

  it("saves each brief and keeps going when one token fails", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tr-daily-"));
    const results = await runDaily([BAD, GOOD], deps(dir));
    expect(results[0]).toMatchObject({ mint: BAD, ok: false, error: "pool not found" });
    expect(results[1]).toMatchObject({ mint: GOOD, ok: true, unavailable: ["Holders"] });
    expect(results[1]?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(existsSync(results[1]?.path as string)).toBe(true);
  });

  it("summarizes results and never claims an anchor", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tr-daily-"));
    const text = summarize(await runDaily([GOOD, BAD], deps(dir)), "2026-12-13");
    expect(text).toContain("2026-12-13");
    expect(text).toContain("not available: Holders");
    expect(text).toContain("failed: pool not found");
    expect(text).toContain("Nothing is anchored automatically");
  });
});
