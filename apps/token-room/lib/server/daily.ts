import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { RpcOptions } from "@long-tail/core";
import type { CoinGeckoClient } from "@long-tail/core/server";
import { reportHash } from "../anchor";
import { type Brief, buildBrief, type Narrator } from "../brief";
import { saveReport } from "./save";
import { isMint, REPORTS_DIR } from "./store";

/**
 * The scheduled daily brief (spec 003): one brief per watched token, saved to the report store.
 * Each token runs on its own, so one failure doesn't stop the others. Never signs or anchors:
 * anchoring stays a founder's wallet action.
 */

export const WATCHLIST = join(/* turbopackIgnore: true */ process.cwd(), "watchlist.json");

export interface DailyResult {
  mint: string;
  ok: boolean;
  path?: string;
  hash?: string;
  unavailable?: string[];
  error?: string;
}

/** Mints from watchlist.json: `{ "mints": ["<mint>", ...] }`. Invalid entries are dropped. */
export function readWatchlist(path = WATCHLIST): string[] {
  const raw = JSON.parse(readFileSync(path, "utf8")) as { mints?: unknown };
  const mints = Array.isArray(raw.mints) ? raw.mints : [];
  return [...new Set(mints.filter((m): m is string => typeof m === "string" && isMint(m)))];
}

export async function runDaily(
  mints: string[],
  deps: {
    client: CoinGeckoClient;
    rpc: RpcOptions;
    narrator?: Narrator;
    now?: () => Date;
    dir?: string;
    build?: (mint: string) => Promise<Brief>;
  },
): Promise<DailyResult[]> {
  const out: DailyResult[] = [];
  for (const mint of mints) {
    try {
      const brief = deps.build
        ? await deps.build(mint)
        : await buildBrief(mint, {
            client: deps.client,
            rpc: deps.rpc,
            ...(deps.narrator ? { narrator: deps.narrator } : {}),
            ...(deps.now ? { now: deps.now } : {}),
          });
      const path = saveReport(brief, deps.dir ?? REPORTS_DIR);
      out.push({
        mint,
        ok: true,
        path,
        hash: reportHash(brief),
        unavailable: brief.sections.filter((s) => s.status === "unavailable").map((s) => s.title),
      });
    } catch (err) {
      out.push({ mint, ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return out;
}

/** Markdown summary for the scheduled job's pull request. */
export function summarize(results: DailyResult[], date: string): string {
  const lines = [`Daily Token Room briefs for ${date}.`, ""];
  for (const r of results) {
    if (r.ok)
      lines.push(
        `- \`${r.mint}\`: saved \`${r.hash?.slice(0, 12)}…\`${r.unavailable?.length ? ` (not available: ${r.unavailable.join(", ")})` : ""}`,
      );
    else lines.push(`- \`${r.mint}\`: failed: ${r.error}`);
  }
  lines.push("", "Nothing is anchored automatically: a founder anchors a report from its page.");
  return lines.join("\n");
}
