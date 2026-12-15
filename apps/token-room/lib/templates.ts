import type { BriefFigure } from "./brief";

/**
 * The closed sentence set. The deterministic brief is built only from these sentences, and prose
 * (narrator text, section summary and watch text) is valid only when every sentence, after
 * whitespace normalisation, is exactly one of them. A word-level check can always be walked around
 * by a sentence made of allowed words ("Price today is under the price last month."); a closed set
 * cannot. Figures are {{fig:<id>}} and changes {{chg:<id>}}; code renders values and direction. Each sentence also carries `when(figures)`, the condition on the
 * stored figures under which it is true; a report whose figures contradict a sentence is rejected.
 */
type Figures = Record<string, BriefFigure>;
type Predicate = (f: Figures) => boolean;

interface Template {
  text: string;
  /** The condition on the stored figures under which brief.ts emits this sentence. */
  when: Predicate;
}

const has =
  (...ids: string[]): Predicate =>
  (f) =>
    ids.every((id) => Object.hasOwn(f, id));
const lacks =
  (...ids: string[]): Predicate =>
  (f) =>
    ids.every((id) => !Object.hasOwn(f, id));
const all =
  (...ps: Predicate[]): Predicate =>
  (f) =>
    ps.every((p) => p(f));
const num = (f: Figures, id: string): number | undefined => {
  const v = Object.hasOwn(f, id) ? f[id]?.figure.value : undefined;
  return typeof v === "number" ? v : undefined;
};
/** The figure's value is above `limit`; a missing figure is never above. */
const above =
  (id: string, limit: number): Predicate =>
  (f) =>
    (num(f, id) ?? Number.NEGATIVE_INFINITY) > limit;
/** An authority figure that is present and still names an authority (not "renounced"). */
const authority = (f: Figures, id: string): boolean | undefined => {
  const v = Object.hasOwn(f, id) ? f[id]?.figure.value : undefined;
  return typeof v === "string" ? v !== "renounced" : undefined;
};
const authoritiesKnown: Predicate = (f) =>
  authority(f, "mintAuthority") !== undefined && authority(f, "freezeAuthority") !== undefined;
const setAuthorities =
  (mint: boolean, freeze: boolean): Predicate =>
  (f) =>
    authoritiesKnown(f) &&
    authority(f, "mintAuthority") === mint &&
    authority(f, "freezeAuthority") === freeze;
const washPattern: Predicate = (f) =>
  above("roundTripWallets", 3)(f) || above("equalSizeTrades", 10)(f);
const anyAuthoritySet: Predicate = (f) =>
  authority(f, "mintAuthority") === true || authority(f, "freezeAuthority") === true;
const gapIsWide: Predicate = all(has("gapPoolLow", "gapPoolHigh"), above("priceGap", 2));
/** The figure's value is a number at or below `limit`; a missing figure is never within. */
const within =
  (id: string, limit: number): Predicate =>
  (f) => {
    const v = num(f, id);
    return v !== undefined && v <= limit;
  };
/** Exactly one pool is deep enough to compare; zero or an unknown count is never one. */
const singleEligiblePool: Predicate = (f) => num(f, "eligiblePools") === 1;
/** A price gap within the normal range, or provably no comparison (at most one eligible pool). */
const gapIsNormal: Predicate = (f) =>
  Object.hasOwn(f, "priceGap")
    ? within("priceGap", 2)(f)
    : (num(f, "eligiblePools") ?? Number.POSITIVE_INFINITY) <= 1;
const authoritiesRenounced: Predicate = setAuthorities(false, false);
/**
 * Positive evidence that no watch sentence applies: every check ran and came back normal. A missing
 * figure is never evidence of calm, so "Nothing unusual to watch today." needs all of them.
 */
export const nothingToWatch: Predicate = all(
  gapIsNormal,
  within("top10Share", 50),
  authoritiesRenounced,
  within("roundTripWallets", 3),
  within("equalSizeTrades", 10),
  has("tradesSampled"),
);

const TEMPLATES: readonly Template[] = [
  // Frame
  { text: "Daily brief.", when: () => true },
  { text: "See the figure table for the sourced numbers.", when: () => true },
  { text: "Nothing unusual to watch today.", when: nothingToWatch },
  { text: "Not available in this run.", when: () => true },
  // Price
  { text: "Price {{fig:price}}.", when: all(has("price"), lacks("volume24h", "change24h")) },
  {
    text: "Price {{fig:price}}, with {{fig:volume24h}} traded.",
    when: all(has("price", "volume24h"), lacks("change24h")),
  },
  {
    text: "Price {{fig:price}}; it {{chg:change24h}} over the last day in the deepest pool.",
    when: all(has("price", "change24h"), lacks("volume24h")),
  },
  {
    text: "Price {{fig:price}}; it {{chg:change24h}} over the last day in the deepest pool, with {{fig:volume24h}} traded.",
    when: has("price", "change24h", "volume24h"),
  },
  { text: "The price change is unavailable in this run.", when: lacks("change24h") },
  // Liquidity
  {
    text: "{{fig:liquidityTotal}} of liquidity across {{fig:poolCount}} pools; the deepest holds {{fig:deepestPool}}.",
    when: has("liquidityTotal", "poolCount", "deepestPool"),
  },
  { text: "Prices differ by up to {{fig:priceGap}} between pools.", when: has("priceGap") },
  {
    text: "Only a single pool is deep enough to compare prices.",
    when: all(singleEligiblePool, lacks("priceGap")),
  },
  {
    text: "Price gap between pools {{fig:gapPoolLow}} and {{fig:gapPoolHigh}} is wide; arbitrage or a thin pool may be involved.",
    when: gapIsWide,
  },
  // Holders
  {
    text: "The largest wallets together hold {{fig:top10Share}}; the single largest holds {{fig:top1Share}}.",
    when: has("top10Share", "top1Share"),
  },
  { text: "{{fig:holderCount}} holders.", when: all(has("holderCount"), lacks("holderChange30d")) },
  {
    text: "{{fig:holderCount}} holders ({{chg:holderChange30d}} over the last month).",
    when: has("holderCount", "holderChange30d"),
  },
  {
    text: "The latest holder count is not available.",
    when: lacks("holderCount", "holderChange30d"),
  },
  { text: "Holder count history is not available.", when: lacks("holderCount", "holderChange30d") },
  { text: "A majority of the supply sits in the largest wallets.", when: above("top10Share", 50) },
  // Authorities
  {
    text: "Mint and freeze authority are both renounced: supply is fixed and accounts cannot be frozen.",
    when: setAuthorities(false, false),
  },
  { text: "Still set: mint authority.", when: setAuthorities(true, false) },
  { text: "Still set: freeze authority.", when: setAuthorities(false, true) },
  { text: "Still set: mint and freeze authority.", when: setAuthorities(true, true) },
  {
    text: "Investors will ask when the remaining authority will be renounced.",
    when: all(authoritiesKnown, anyAuthoritySet),
  },
  // Trading
  {
    text: "In {{fig:tradesSampled}} recent trades: {{fig:roundTripWallets}} wallets bought and sold within minutes, {{fig:equalSizeTrades}} trades came in repeated equal sizes.",
    when: all(
      has("tradesSampled", "roundTripWallets", "equalSizeTrades"),
      lacks("volumeToLiquidity"),
    ),
  },
  {
    text: "In {{fig:tradesSampled}} recent trades: {{fig:roundTripWallets}} wallets bought and sold within minutes, {{fig:equalSizeTrades}} trades came in repeated equal sizes, and daily volume is {{fig:volumeToLiquidity}} liquidity.",
    when: has("tradesSampled", "roundTripWallets", "equalSizeTrades", "volumeToLiquidity"),
  },
  {
    text: "Pattern seen that can indicate wash trading; check the wallets before drawing conclusions.",
    when: washPattern,
  },
];

const BY_TEXT: ReadonlyMap<string, Template> = new Map(TEMPLATES.map((t) => [t.text, t]));

export const APPROVED_TEMPLATES: ReadonlySet<string> = new Set(BY_TEXT.keys());

const LEAD = /^What to watch:\s+/u;

/** Sentences of `text` that are not exactly an approved template (whitespace normalised). */
export function unapprovedSentences(text: string): string[] {
  const flat = text.replace(/\s+/gu, " ").trim();
  if (flat === "") return [];
  return flat
    .split(/(?<=[.!?])\s+/u)
    .map((s) => s.replace(LEAD, ""))
    .filter((s) => !APPROVED_TEMPLATES.has(s));
}

/**
 * Approved sentences of `text` whose condition does not hold for `figures`: the sentence is in the
 * closed set but the report's own figures contradict it (or lack what it needs). Unapproved
 * sentences are reported by `unapprovedSentences`, not here.
 */
export function unsupportedSentences(text: string, figures: Record<string, BriefFigure>): string[] {
  const flat = text.replace(/\s+/gu, " ").trim();
  if (flat === "") return [];
  return flat
    .split(/(?<=[.!?])\s+/u)
    .map((s) => s.replace(LEAD, ""))
    .filter((s) => {
      const t = BY_TEXT.get(s);
      return t !== undefined && !t.when(figures);
    });
}
