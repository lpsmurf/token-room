import type { PoolInfo, Trade } from "./sources";

/** Pools deep enough (and priced) to be compared against each other. */
export function eligiblePoolCount(pools: PoolInfo[], minReserveUsd = 1_000): number {
  return pools.filter((p) => p.reserveUsd >= minReserveUsd && p.priceUsd > 0).length;
}

/** Largest price gap between pools with at least `minReserveUsd`, as a percent of the lower price. */
export function largestGap(pools: PoolInfo[], minReserveUsd = 1_000) {
  const usable = pools.filter((p) => p.reserveUsd >= minReserveUsd && p.priceUsd > 0);
  if (usable.length < 2) return undefined;
  let lo = usable[0] as PoolInfo;
  let hi = usable[0] as PoolInfo;
  for (const p of usable) {
    if (p.priceUsd < lo.priceUsd) lo = p;
    if (p.priceUsd > hi.priceUsd) hi = p;
  }
  return {
    pct: ((hi.priceUsd - lo.priceUsd) / lo.priceUsd) * 100,
    low: lo.address,
    high: hi.address,
  };
}

/** Wallets that both bought and sold within `windowMs` of each other in the sample. */
export function roundTripWallets(trades: Trade[], windowMs = 10 * 60_000): number {
  const byWallet = new Map<string, Trade[]>();
  for (const t of trades) byWallet.set(t.from, [...(byWallet.get(t.from) ?? []), t]);
  let n = 0;
  for (const list of byWallet.values()) {
    const buys = list.filter((t) => t.kind === "buy").map((t) => Date.parse(t.at));
    const sells = list.filter((t) => t.kind === "sell").map((t) => Date.parse(t.at));
    if (buys.some((b) => sells.some((s) => Math.abs(s - b) <= windowMs))) n++;
  }
  return n;
}

/** Trades whose USD size (to the cent) repeats at least `minRepeat` times in the sample. */
export function equalSizeTrades(trades: Trade[], minRepeat = 5): number {
  const counts = new Map<string, number>();
  for (const t of trades) {
    const k = t.volumeUsd.toFixed(2);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  let n = 0;
  for (const c of counts.values()) if (c >= minRepeat) n += c;
  return n;
}

/** Percent change between the first and last point of a holder-count series. */
export function seriesChangePct(points: [string, number | undefined][]): number | undefined {
  const first = points[0]?.[1];
  const last = points[points.length - 1]?.[1];
  if (first === undefined || last === undefined || first <= 0) return undefined;
  return ((last - first) / first) * 100;
}
