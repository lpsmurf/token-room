import { rmSync } from "node:fs";
import { join } from "node:path";
import { CoinGeckoClient } from "@long-tail/core/server";
import { buildBrief } from "../lib/brief";
import { saveReport } from "../lib/server/save";
// @ts-expect-error: plain ESM mock module without types
import { MINT, mockFetch } from "./mocks.mjs";

const REPORTS = join(import.meta.dirname, "..", ".e2e-reports");

/** Writes one report for the mock token, built by the real brief code over the mock upstreams. */
export default async function setup() {
  rmSync(join(REPORTS, MINT), { recursive: true, force: true });
  const client = new CoinGeckoClient({ apiKey: "e2e", fetch: mockFetch, sleep: async () => {} });
  const brief = await buildBrief(MINT, {
    client,
    rpc: { rpcUrl: "https://rpc.e2e.test", fetch: mockFetch, log: client.log },
    now: () => new Date("2026-12-12T12:00:00Z"),
  });
  saveReport(brief, REPORTS);
  return () => rmSync(join(REPORTS, MINT), { recursive: true, force: true });
}
