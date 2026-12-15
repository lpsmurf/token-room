// token-room CLI. Usage:
//   pnpm --filter @long-tail/token-room cli brief <mint> [--out brief.json] [--save]
//   pnpm --filter @long-tail/token-room cli anchor-tx <brief.json> <feePayer>
//   pnpm --filter @long-tail/token-room cli verify <brief.json> <signature>
//   pnpm --filter @long-tail/token-room cli daily [--summary summary.md]   (every mint in watchlist.json)
// Reads COINGECKO_API_KEY, SOLANA_RPC_URL and SOLANA_CLUSTER (or NEXT_PUBLIC_SOLANA_CLUSTER) from the environment. Never signs anything.
import { readFileSync, writeFileSync } from "node:fs";
import { CoinGeckoClient } from "@long-tail/core/server";
import { prepareAnchor, verifyReport } from "../lib/anchor";
import { type Brief, buildBrief } from "../lib/brief";
import { fmt } from "../lib/format";
import { readWatchlist, runDaily, summarize } from "../lib/server/daily";
import { rpcUrl } from "../lib/server/rpc";
import { saveReport } from "../lib/server/save";

const RPC = rpcUrl();

async function main(argv: string[]) {
  const [cmd, a, b] = argv;
  if (cmd === "brief" && a) {
    const client = CoinGeckoClient.fromEnv();
    const brief = await buildBrief(a, { client, rpc: { rpcUrl: RPC, log: client.log } });
    const outIdx = argv.indexOf("--out");
    if (outIdx > 0 && argv[outIdx + 1])
      writeFileSync(argv[outIdx + 1] as string, `${JSON.stringify(brief, null, 2)}\n`);
    print(brief);
    if (argv.includes("--save")) console.log(`Saved ${saveReport(brief)}`);
    return;
  }
  if (cmd === "daily") {
    const mints = readWatchlist();
    if (mints.length === 0) {
      console.log("watchlist.json has no mints; nothing to do.");
      return;
    }
    const client = CoinGeckoClient.fromEnv();
    const results = await runDaily(mints, { client, rpc: { rpcUrl: RPC, log: client.log } });
    const text = summarize(results, new Date().toISOString().slice(0, 10));
    console.log(text);
    const sumIdx = argv.indexOf("--summary");
    if (sumIdx > 0 && argv[sumIdx + 1]) writeFileSync(argv[sumIdx + 1] as string, `${text}\n`);
    if (results.some((r) => !r.ok)) process.exitCode = 1;
    return;
  }
  if (cmd === "anchor-tx" && a && b) {
    const brief = JSON.parse(readFileSync(a, "utf8")) as Brief;
    const tx = await prepareAnchor(brief, b, { rpcUrl: RPC });
    console.log(tx.summary);
    console.log(`Unsigned transaction (base64), sign with ${b}'s wallet before ${tx.expiresAt}:`);
    console.log(tx.base64);
    return;
  }
  if (cmd === "verify" && a && b) {
    const brief = JSON.parse(readFileSync(a, "utf8")) as Brief;
    const v = await verifyReport(brief, b, { rpcUrl: RPC });
    console.log(
      v.ok
        ? `Verified: anchored at ${v.blockTime ?? "unknown time"}.`
        : `NOT verified: ${v.reason}`,
    );
    if (!v.ok) {
      console.log(`expected ${v.expected}`);
      if (v.found) console.log(`found    ${v.found}`);
      process.exitCode = 1;
    }
    return;
  }
  console.error(
    "Usage: token-room brief <mint> [--out file] [--save] | daily [--summary file] | anchor-tx <brief.json> <feePayer> | verify <brief.json> <signature>",
  );
  process.exitCode = 2;
}

function print(brief: Brief) {
  console.log(`\n${brief.symbol ?? brief.name ?? brief.mint} · ${brief.asOf}\n`);
  for (const s of brief.sections) {
    console.log(
      `## ${s.title}${s.status === "unavailable" ? ` (not available: ${s.reason})` : ""}`,
    );
    for (const id of s.figureIds) {
      const f = brief.figures[id];
      if (!f) continue;
      const src = f.figure.sources.map((r) => r.endpoint).join(", ");
      console.log(`  ${f.label}: ${fmt(f.figure.value, f.format)}   [${src} @ ${f.figure.asOf}]`);
    }
    if (s.watch) console.log(`  Watch: ${s.watch}`);
  }
  console.log(`\n${brief.narrative}\n`);
  console.log(`${brief.attribution.text}\n`);
}

main(process.argv.slice(2)).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
