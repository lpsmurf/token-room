// Token Room MCP server (stdio). Tools: get_brief, list_reports, prepare_anchor, verify_report.
// Add to an MCP client:  pnpm --filter @long-tail/token-room mcp
// Reads COINGECKO_API_KEY and SOLANA_RPC_URL from the environment (.env.local). Never signs.
import { CoinGeckoClient } from "@long-tail/core/server";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { memoFor, prepareAnchor, verifyReport } from "../lib/anchor";
import { buildBrief } from "../lib/brief";
import { fmt } from "../lib/format";
import { renderNarrative, ungroundedNumbers } from "../lib/grounding";
import { rpcUrl } from "../lib/server/rpc";
import { saveReport } from "../lib/server/save";
import { listDates, readReport, resolveDate } from "../lib/server/store";

const server = new McpServer({ name: "token-room", version: "0.1.0" });
const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const mint = z
  .string()
  .regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/)
  .describe("Solana token mint address");
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .describe("Report date (YYYY-MM-DD); latest if omitted");

server.registerTool(
  "get_brief",
  {
    title: "Daily brief",
    description:
      "Build today's ops brief for a Solana token: price, liquidity per pool and price gaps, holder concentration, mint/freeze authority, trading patterns. Every number carries the CoinGecko or RPC call behind it.",
    inputSchema: {
      mint,
      save: z
        .boolean()
        .optional()
        .describe("Save to reports/<mint>/<date>/<hash>.json (never overwrites)"),
    },
  },
  async ({ mint: m, save }) => {
    const client = CoinGeckoClient.fromEnv();
    const brief = await buildBrief(m, { client, rpc: { rpcUrl: rpcUrl(), log: client.log } });
    // Check the template, never the rendered narrative (it contains digits).
    const lines = [
      ungroundedNumbers(brief.narrativeTemplate, brief.figures).length === 0
        ? renderNarrative(brief.narrativeTemplate, brief.figures)
        : "Daily brief. See the figure table for the sourced numbers.",
      "",
    ];
    for (const s of brief.sections) {
      lines.push(`${s.title}${s.status === "unavailable" ? ` (not available: ${s.reason})` : ""}`);
      for (const id of s.figureIds) {
        const f = brief.figures[id];
        if (f)
          lines.push(
            `- ${f.label}: ${fmt(f.figure.value, f.format)} [${f.figure.sources.map((r) => r.endpoint).join(", ")} @ ${f.figure.asOf}]`,
          );
      }
    }
    lines.push("", brief.attribution.text);
    if (save) lines.push("", `Saved ${saveReport(brief)}`);
    return text(lines.join("\n"));
  },
);

server.registerTool(
  "list_reports",
  {
    title: "List reports",
    description: "Dates of saved reports for a token, newest first.",
    inputSchema: { mint },
  },
  async ({ mint: m }) => text(listDates(m).join("\n") || "No saved reports."),
);

server.registerTool(
  "prepare_anchor",
  {
    title: "Prepare anchor",
    description:
      "Prepare an UNSIGNED Solana Memo transaction that anchors a saved report's SHA-256 hash. The founder signs it in their own wallet; this tool never signs or sends.",
    inputSchema: {
      mint,
      date,
      fee_payer: mint.describe("Founder wallet that will sign and pay the fee"),
    },
  },
  async ({ mint: m, date: d, fee_payer }) => {
    const resolved = resolveDate(m, d);
    const report = resolved ? readReport(m, resolved) : undefined;
    if (!report || !resolved)
      return text("No saved report for that token and date. Run get_brief with save first.");
    const tx = await prepareAnchor(report, fee_payer, { rpcUrl: rpcUrl() });
    return text(
      [
        tx.summary,
        `Memo: ${memoFor(report)}`,
        `Expires: ${tx.expiresAt}`,
        "Unsigned transaction (base64):",
        tx.base64,
      ].join("\n"),
    );
  },
);

server.registerTool(
  "verify_report",
  {
    title: "Verify report",
    description: "Re-hash a saved report and compare it with the memo in a Solana transaction.",
    inputSchema: {
      mint,
      date,
      signature: z.string().min(64).max(90),
      report_hash: z
        .string()
        .regex(/^[0-9a-f]{64}$/)
        .optional()
        .describe(
          "SHA-256 of the exact report version that was anchored; the day's latest if omitted",
        ),
    },
  },
  async ({ mint: m, date: d, signature, report_hash }) => {
    const resolved = resolveDate(m, d);
    const report = resolved ? readReport(m, resolved, report_hash) : undefined;
    if (!report) return text("No saved report for that token, date and hash.");
    const note = report_hash
      ? ""
      : "\nNo report_hash given: checked the day's latest saved version. If several versions were saved that day, pass report_hash.";
    const v = await verifyReport(report, signature, { rpcUrl: rpcUrl() });
    return text(
      v.ok
        ? `Verified: the ${resolved} report is unchanged since it was anchored${v.blockTime ? ` at ${v.blockTime}` : ""}.${note}`
        : `NOT verified: ${v.reason}\nexpected ${v.expected}${v.found ? `\nfound    ${v.found}` : ""}${note}`,
    );
  },
);

await server.connect(new StdioServerTransport());
