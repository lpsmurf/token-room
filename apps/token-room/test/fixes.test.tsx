import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { POST as anchorPost } from "../app/api/anchor/route";
import { POST as anchorTxPost } from "../app/api/anchor-tx/route";
import { ReportView } from "../app/ReportView";
import { reportHash } from "../lib/anchor";
import { ATTRIBUTION } from "../lib/attribution";
import type { Brief } from "../lib/brief";
import { rpcUrl } from "../lib/server/rpc";
import { saveReport } from "../lib/server/save";
import { readReport } from "../lib/server/store";

const MINT = "MintMintMintMintMintMintMintMintMintMintMint";
const src = [{ endpoint: "/coins/x", asOf: "2026-12-12T07:00:00Z" }];
const brief = (template: string, change24h = 12.44) =>
  ({
    version: 1,
    mint: MINT,
    asOf: "2026-12-12T07:00:00Z",
    sections: [],
    figures: {
      change24h: {
        label: "24h change",
        format: "pct",
        change: true,
        figure: { value: change24h, asOf: src[0]?.asOf, sources: src },
      },
    },
    narrativeTemplate: template,
    attribution: ATTRIBUTION,
    narrative: template,
    narrativeSource: "template",
    callLog: [],
  }) as unknown as Brief;

const post = (body: string) =>
  ({ json: async () => JSON.parse(body) }) as unknown as Parameters<typeof anchorPost>[0];

describe("review fixes", () => {
  it("ReportView renders {{chg:id}} with direction and size, no raw placeholder", () => {
    const html = renderToStaticMarkup(<ReportView brief={brief("Price {{chg:change24h}}.")} />);
    expect(html).toContain("rose 12.4%");
    expect(html).not.toContain("{{");
  });

  it("verify by hash loads the anchored version, not the day's latest", () => {
    const dir = mkdtempSync(join(tmpdir(), "tr-"));
    const a = brief("a");
    const b = brief("b");
    saveReport(a, dir);
    saveReport(b, dir);
    expect(reportHash(readReport(MINT, "2026-12-12", undefined, dir) as Brief)).toBe(reportHash(b));
    expect(reportHash(readReport(MINT, "2026-12-12", reportHash(a), dir) as Brief)).toBe(
      reportHash(a),
    );
  });

  it("anchor routes answer 400 to a JSON null body", async () => {
    expect((await anchorPost(post("null"))).status).toBe(400);
    expect((await anchorTxPost(post("null"))).status).toBe(400);
    expect((await anchorTxPost(post("[1]"))).status).toBe(400);
  });

  it("server RPC follows SOLANA_CLUSTER, then NEXT_PUBLIC_SOLANA_CLUSTER", () => {
    expect(rpcUrl({})).toContain("mainnet-beta");
    expect(rpcUrl({ SOLANA_CLUSTER: "devnet" })).toContain("devnet");
    expect(rpcUrl({ NEXT_PUBLIC_SOLANA_CLUSTER: "testnet" })).toContain("testnet");
    expect(rpcUrl({ SOLANA_CLUSTER: "devnet", SOLANA_RPC_URL: "http://x" })).toBe("http://x");
  });
});
