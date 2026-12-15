import {
  type CallLogEntry,
  type CallRef,
  type Figure,
  figure,
  type Missing,
  missing,
  type RpcOptions,
} from "@long-tail/core";
import type { CoinGeckoClient } from "@long-tail/core/server";
import { ATTRIBUTION, type Attribution } from "./attribution";
import { type Format, fmt } from "./format";
import { renderNarrative, ungroundedNumbers } from "./grounding";
import {
  eligiblePoolCount,
  equalSizeTrades,
  largestGap,
  roundTripWallets,
  seriesChangePct,
} from "./signals";
import {
  holdersChart,
  mintAuthorities,
  poolTrades,
  tokenData,
  tokenPools,
  topHolders,
} from "./sources";
import { nothingToWatch, unapprovedSentences, unsupportedSentences } from "./templates";

/** The one title each section ID carries. validate.ts rejects any other title. */
export const SECTION_TITLES: Record<Section["id"], string> = {
  price: "Price",
  liquidity: "Liquidity",
  holders: "Holders",
  authorities: "Mint and freeze authority",
  trading: "Trading patterns",
};

export interface BriefFigure {
  label: string;
  format: Format;
  figure: Figure<number | string>;
  /** A change over time: prose references it as {{chg:id}}, and code renders direction and size. */
  change?: boolean;
}

export interface Section {
  id: "price" | "liquidity" | "holders" | "authorities" | "trading";
  title: string;
  status: "ok" | "unavailable";
  reason?: string;
  figureIds: string[];
  summary: string;
  watch?: string;
  /** Grounded prose with {{fig:id}} placeholders; `summary` is this rendered by code. Absent when unavailable. */
  summaryTemplate?: string;
  /** Same for `watch`. */
  watchTemplate?: string;
}

export interface Brief {
  version: 1;
  mint: string;
  name?: string;
  symbol?: string;
  asOf: string;
  sections: Section[];
  figures: Record<string, BriefFigure>;
  /** Figures that could not be produced this run, with why; absent when nothing is missing. */
  missingFigures?: Record<string, { label: string; missing: Missing }>;
  /** Prose as written, figures as {{fig:id}} placeholders; `narrative` is this, rendered by code. */
  narrativeTemplate: string;
  narrative: string;
  /** CoinGecko and GeckoTerminal credit (FR-006); shown with every rendering of the report. */
  attribution: Attribution;
  narrativeSource: "template" | "model";
  callLog: CallLogEntry[];
}

/**
 * Optional language model: gets the figure table, returns prose with no digits, number words,
 * ordinals, fractions or multipliers. It must write each figure as `placeholder` ({{fig:<id>}}, or
 * {{chg:<id>}} for a change); code renders the value, unit, direction and size. It never states
 * a magnitude or a direction ("rose", "tenfold", "doubled") in its own words. Outside placeholders
 * it may only use words from the closed LEXICON in grounding.ts, and every sentence must be exactly
 * one of APPROVED_TEMPLATES (templates.ts). Anything else falls back to the deterministic template.
 */
export type Narrator = (input: {
  token: string;
  table: { id: string; label: string; value: string; placeholder: string }[];
}) => Promise<string>;

export interface BriefDeps {
  client: CoinGeckoClient;
  rpc: RpcOptions;
  narrator?: Narrator;
  now?: () => Date;
}

/** Builds the daily brief for `mint`. Each section fails on its own; the rest still ships. */
export async function buildBrief(mint: string, deps: BriefDeps): Promise<Brief> {
  const { client } = deps;
  const figures: Record<string, BriefFigure> = {};
  const put = (
    id: string,
    label: string,
    format: Format,
    value: number | string,
    refs: CallRef[],
    isChange = false,
  ) => {
    // A non-finite value (overflow, 0/0) must fail the section, never be stored as a figure.
    if (typeof value === "number" && !Number.isFinite(value))
      throw new Error(`Figure ${id} is not a finite number.`);
    figures[id] = {
      label,
      format,
      figure: figure(value, format === "usd" ? "USD" : format, refs),
      ...(isChange ? { change: true } : {}),
    };
    return id;
  };
  const missingFigures: Record<string, { label: string; missing: Missing }> = {};
  /** Prose reference to a figure; code renders the value later. */
  const show = (id: string) => `{{fig:${id}}}`;
  /** Prose reference to a change; code renders "rose 3.1%", "fell 3.1%" or "was flat". */
  const chg = (id: string) => `{{chg:${id}}}`;
  const sections: Section[] = [];
  /** Section prose with {{fig:id}} placeholders, for the template narrative. */
  const raw = new Map<Section["id"], { summary: string; watch?: string | undefined }>();
  const section = async (
    id: Section["id"],
    build: () => Promise<{ figureIds: string[]; summary: string; watch?: string }>,
  ) => {
    const title = SECTION_TITLES[id];
    try {
      const built = await build();
      // Section prose goes through the same grounding rule as the narrative.
      const prose = built.watch ? `${built.summary} ${built.watch}` : built.summary;
      if (
        ungroundedNumbers(prose, figures).length > 0 ||
        unapprovedSentences(prose).length > 0 ||
        unsupportedSentences(prose, figures).length > 0
      )
        throw new Error("Section text failed the grounding check.");
      raw.set(id, built);
      sections.push({
        id,
        title,
        status: "ok",
        figureIds: built.figureIds,
        summary: renderNarrative(built.summary, figures),
        summaryTemplate: built.summary,
        ...(built.watch
          ? { watch: renderNarrative(built.watch, figures), watchTemplate: built.watch }
          : {}),
      });
    } catch (err) {
      sections.push({
        id,
        title,
        status: "unavailable",
        reason: err instanceof Error ? err.message : String(err),
        figureIds: [],
        summary: "Not available in this run.",
      });
    }
  };

  let name: string | undefined;
  let symbol: string | undefined;
  let pools: Awaited<ReturnType<typeof tokenPools>> | undefined;

  await section("price", async () => {
    const { info, ref } = await tokenData(client, mint);
    name = info.name;
    symbol = info.symbol;
    if (info.priceUsd === undefined) throw new Error("CoinGecko has no price for this token.");
    const ids = [put("price", "Price", "usd", info.priceUsd, [ref])];
    if (info.volume24hUsd !== undefined)
      ids.push(put("volume24h", "24 h volume", "usd", info.volume24hUsd, [ref]));
    if (info.fdvUsd !== undefined)
      ids.push(put("fdv", "Fully diluted value", "usd", info.fdvUsd, [ref]));
    // Pools are optional here: a failed lookup must not hide the price and volume already read.
    let poolsFailed = false;
    try {
      pools = await tokenPools(client, mint);
    } catch (err) {
      poolsFailed = true;
      missingFigures.change24h = {
        label: "24 h change (deepest pool)",
        missing: missing(
          "upstream_error",
          [],
          err instanceof Error ? err.message : "Pool lookup failed.",
        ),
      };
    }
    const change = pools?.pools[0]?.change24hPct;
    if (pools && change !== undefined)
      ids.push(put("change24h", "24 h change (deepest pool)", "pct", change, [pools.ref], true));
    const summary =
      `Price ${show("price")}` +
      (figures.change24h ? `; it ${chg("change24h")} over the last day in the deepest pool` : "") +
      (figures.volume24h ? `, with ${show("volume24h")} traded` : "") +
      "." +
      (poolsFailed ? " The price change is unavailable in this run." : "");
    return { figureIds: ids, summary };
  });

  await section("liquidity", async () => {
    const p = pools ?? (await tokenPools(client, mint));
    if (p.pools.length === 0) throw new Error("No pools found.");
    const total = p.pools.reduce((t, x) => t + x.reserveUsd, 0);
    const ids = [
      put("liquidityTotal", "Liquidity across pools", "usd", total, [p.ref]),
      put("poolCount", "Pools", "count", p.pools.length, [p.ref]),
      put("deepestPool", "Deepest pool liquidity", "usd", p.pools[0]?.reserveUsd ?? 0, [p.ref]),
    ];
    const gap = largestGap(p.pools);
    const eligible = eligiblePoolCount(p.pools);
    ids.push(put("eligiblePools", "Pools deep enough to compare", "count", eligible, [p.ref]));
    let summary = `${show("liquidityTotal")} of liquidity across ${show("poolCount")} pools; the deepest holds ${show("deepestPool")}.`;
    let watch: string | undefined;
    if (gap) {
      ids.push(put("priceGap", "Largest price gap between pools", "pct", gap.pct, [p.ref]));
      summary += ` Prices differ by up to ${show("priceGap")} between pools.`;
      if (gap.pct > 2) {
        ids.push(put("gapPoolLow", "Pool with the lower price", "text", gap.low, [p.ref]));
        ids.push(put("gapPoolHigh", "Pool with the higher price", "text", gap.high, [p.ref]));
        watch = `Price gap between pools ${show("gapPoolLow")} and ${show("gapPoolHigh")} is wide; arbitrage or a thin pool may be involved.`;
      }
    } else if (eligible === 1) {
      summary += " Only a single pool is deep enough to compare prices.";
    }
    return watch ? { figureIds: ids, summary, watch } : { figureIds: ids, summary };
  });

  await section("holders", async () => {
    const { holders, ref } = await topHolders(client, mint);
    if (holders.length === 0) throw new Error("No holder data.");
    const sorted = [...holders].sort((a, b) => a.rank - b.rank);
    const top10 = sorted.slice(0, 10).reduce((t, h) => t + h.percentage, 0);
    const ids = [
      put("top10Share", "Share held by the ten largest wallets", "pct", top10, [ref]),
      put("top1Share", "Share held by the largest wallet", "pct", sorted[0]?.percentage ?? 0, [
        ref,
      ]),
    ];
    let summary = `The largest wallets together hold ${show("top10Share")}; the single largest holds ${show("top1Share")}.`;
    try {
      const chart = await holdersChart(client, mint);
      const last = chart.points[chart.points.length - 1]?.[1];
      if (last !== undefined) {
        ids.push(put("holderCount", "Holders", "count", last, [chart.ref]));
        const change = seriesChangePct(chart.points);
        if (change !== undefined)
          ids.push(
            put("holderChange30d", "Holder change, 30 days", "pct", change, [chart.ref], true),
          );
        summary +=
          ` ${show("holderCount")} holders` +
          (figures.holderChange30d ? ` (${chg("holderChange30d")} over the last month).` : ".");
      } else {
        missingFigures.holderCount = {
          label: "Holders",
          missing: missing("upstream_error", [chart.ref], "Latest holder count is missing."),
        };
        summary += " The latest holder count is not available.";
      }
    } catch {
      summary += " Holder count history is not available.";
    }
    const watch = top10 > 50 ? "A majority of the supply sits in the largest wallets." : undefined;
    return watch ? { figureIds: ids, summary, watch } : { figureIds: ids, summary };
  });

  await section("authorities", async () => {
    const { value, ref } = await mintAuthorities(mint, deps.rpc);
    const ids = [
      put("mintAuthority", "Mint authority", "text", value.mintAuthority ?? "renounced", [ref]),
      put("freezeAuthority", "Freeze authority", "text", value.freezeAuthority ?? "renounced", [
        ref,
      ]),
    ];
    const open = [value.mintAuthority && "mint", value.freezeAuthority && "freeze"].filter(Boolean);
    const summary =
      open.length === 0
        ? "Mint and freeze authority are both renounced: supply is fixed and accounts cannot be frozen."
        : `Still set: ${open.join(" and ")} authority.`;
    return open.length === 0
      ? { figureIds: ids, summary }
      : {
          figureIds: ids,
          summary,
          watch: "Investors will ask when the remaining authority will be renounced.",
        };
  });

  await section("trading", async () => {
    const p = pools ?? (await tokenPools(client, mint));
    const deepest = p.pools[0];
    if (!deepest) throw new Error("No pool to read trades from.");
    const { trades, ref } = await poolTrades(client, deepest.address);
    const ids = [
      put("tradesSampled", "Recent trades sampled (deepest pool)", "count", trades.length, [ref]),
      put(
        "roundTripWallets",
        "Wallets that bought and sold within 10 minutes",
        "count",
        roundTripWallets(trades),
        [ref],
      ),
      put("equalSizeTrades", "Trades in repeated equal sizes", "count", equalSizeTrades(trades), [
        ref,
      ]),
    ];
    const vol = figures.volume24h;
    const liq = figures.liquidityTotal;
    if (
      vol &&
      liq &&
      typeof vol.figure.value === "number" &&
      typeof liq.figure.value === "number" &&
      liq.figure.value > 0
    ) {
      ids.push(
        put(
          "volumeToLiquidity",
          "24 h volume to liquidity",
          "ratio",
          vol.figure.value / liq.figure.value,
          [...vol.figure.sources, ...liq.figure.sources],
        ),
      );
    }
    const rt = figures.roundTripWallets?.figure.value as number;
    const eq = figures.equalSizeTrades?.figure.value as number;
    const summary =
      `In ${show("tradesSampled")} recent trades: ${show("roundTripWallets")} wallets bought and sold within minutes, ` +
      `${show("equalSizeTrades")} trades came in repeated equal sizes` +
      (figures.volumeToLiquidity
        ? `, and daily volume is ${show("volumeToLiquidity")} liquidity.`
        : ".");
    const watch =
      rt > 3 || eq > 10
        ? "Pattern seen that can indicate wash trading; check the wallets before drawing conclusions."
        : undefined;
    return watch ? { figureIds: ids, summary, watch } : { figureIds: ids, summary };
  });

  const token = symbol ?? name ?? mint;
  let narrativeTemplate = templateNarrative(sections, raw, figures);
  // Section prose was checked above; a failure here means the template itself is wrong.
  if (
    ungroundedNumbers(narrativeTemplate, figures).length > 0 ||
    unapprovedSentences(narrativeTemplate).length > 0 ||
    unsupportedSentences(narrativeTemplate, figures).length > 0
  )
    narrativeTemplate = "Daily brief. See the figure table for the sourced numbers.";
  let narrativeSource: Brief["narrativeSource"] = "template";
  if (deps.narrator) {
    const table = Object.entries(figures)
      .filter(([, f]) => f.format !== "text")
      .map(([id, f]) => ({
        id,
        label: f.label,
        value: f.change ? renderNarrative(`{{chg:${id}}}`, figures) : fmt(f.figure.value, f.format),
        placeholder: f.change ? `{{chg:${id}}}` : `{{fig:${id}}}`,
      }));
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const text = await deps.narrator({ token, table });
        if (
          ungroundedNumbers(text, figures).length === 0 &&
          unapprovedSentences(text).length === 0 &&
          unsupportedSentences(text, figures).length === 0
        ) {
          narrativeTemplate = text;
          narrativeSource = "model";
          break;
        }
      } catch {
        break;
      }
    }
  }

  const brief: Brief = {
    version: 1,
    mint,
    asOf: (deps.now?.() ?? new Date()).toISOString(),
    sections,
    figures,
    ...(Object.keys(missingFigures).length > 0 ? { missingFigures } : {}),
    narrativeTemplate,
    narrative: renderNarrative(narrativeTemplate, figures),
    attribution: ATTRIBUTION,
    narrativeSource,
    callLog: client.log.toJSON(),
  };
  if (name) brief.name = name;
  if (symbol) brief.symbol = symbol;
  return brief;
}

function templateNarrative(
  sections: Section[],
  raw: Map<Section["id"], { summary: string; watch?: string | undefined }>,
  figures: Record<string, BriefFigure>,
): string {
  const ok = sections.filter((s) => s.status === "ok").map((s) => raw.get(s.id));
  const watch = ok.map((s) => s?.watch).filter(Boolean);
  return [
    "Daily brief.",
    ...ok.map((s) => s?.summary),
    watch.length
      ? `What to watch: ${watch.join(" ")}`
      : nothingToWatch(figures)
        ? "Nothing unusual to watch today."
        : undefined,
  ]
    .filter(Boolean)
    .join(" ");
}
