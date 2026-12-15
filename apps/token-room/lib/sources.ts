/**
 * CoinGecko and RPC reads for the brief. Every result carries the call ref behind it.
 * Endpoints: specs/003-token-room/spec.md, CoinGecko endpoints table.
 */
import { type CallRef, type RpcOptions, rpc } from "@long-tail/core";
import { type CoinGeckoClient, TTL } from "@long-tail/core/server";

const N = "/onchain/networks/solana";

export interface PoolInfo {
  address: string;
  name: string;
  dex?: string;
  reserveUsd: number;
  /** Our token's USD price in this pool. */
  priceUsd: number;
  change24hPct?: number;
  volume24hUsd?: number;
}

/** Strict number: null, undefined, "" and non-finite input are missing, never 0. */
function strictNum(v: unknown): number | undefined {
  if (v === null || v === undefined) return undefined;
  if (typeof v === "string" && v.trim() === "") return undefined;
  if (typeof v !== "number" && typeof v !== "string") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

interface Res {
  id: string;
  attributes: Record<string, unknown>;
  relationships?: Record<string, { data: { id: string } | null }>;
}

export async function tokenPools(client: CoinGeckoClient, mint: string) {
  const { data, ref } = await client.get<{ data: Res[] }>(
    `${N}/tokens/{address}/pools`,
    { address: mint },
    {},
    TTL.pools,
  );
  const pools: PoolInfo[] = [];
  for (const p of data.data ?? []) {
    const a = p.attributes;
    const baseIsOurs = p.relationships?.base_token?.data?.id === `solana_${mint}`;
    const price = strictNum(baseIsOurs ? a.base_token_price_usd : a.quote_token_price_usd);
    const reserve = strictNum(a.reserve_in_usd);
    if (price === undefined || reserve === undefined) continue;
    const pool: PoolInfo = {
      address: String(a.address ?? p.id),
      name: String(a.name ?? ""),
      reserveUsd: reserve,
      priceUsd: price,
    };
    const dex = p.relationships?.dex?.data?.id;
    if (dex) pool.dex = dex;
    const change = strictNum(
      (a.price_change_percentage as Record<string, unknown> | undefined)?.h24,
    );
    // The pool's own price change is for its base token; only use it when that is ours.
    if (baseIsOurs && change !== undefined) pool.change24hPct = change;
    const vol = strictNum((a.volume_usd as Record<string, unknown> | undefined)?.h24);
    if (vol !== undefined) pool.volume24hUsd = vol;
    pools.push(pool);
  }
  pools.sort((x, y) => y.reserveUsd - x.reserveUsd);
  return { pools, ref };
}

export interface TokenInfo {
  name?: string;
  symbol?: string;
  priceUsd?: number;
  fdvUsd?: number;
  marketCapUsd?: number;
  volume24hUsd?: number;
}

export async function tokenData(client: CoinGeckoClient, mint: string) {
  const { data, ref } = await client.get<{ data: Res }>(
    `${N}/tokens/{address}`,
    { address: mint },
    {},
    TTL.price,
  );
  const a = data.data?.attributes ?? {};
  const num = strictNum;
  const info: TokenInfo = {};
  if (typeof a.name === "string") info.name = a.name;
  if (typeof a.symbol === "string") info.symbol = a.symbol;
  const set = (k: keyof TokenInfo, v: number | undefined) => {
    if (v !== undefined && Number.isFinite(v)) (info as Record<string, unknown>)[k] = v;
  };
  set("priceUsd", num(a.price_usd));
  set("fdvUsd", num(a.fdv_usd));
  set("marketCapUsd", num(a.market_cap_usd));
  set("volume24hUsd", num((a.volume_usd as Record<string, unknown> | undefined)?.h24));
  return { info, ref };
}

export interface Holder {
  rank: number;
  address: string;
  label?: string;
  percentage: number;
}

export async function topHolders(client: CoinGeckoClient, mint: string, holders = 40) {
  const { data, ref } = await client.get<{
    data: { attributes: { holders: Record<string, unknown>[] } };
  }>(`${N}/tokens/{address}/top_holders`, { address: mint }, { holders }, TTL.pools);
  const list: Holder[] = (data.data?.attributes?.holders ?? []).map((h) => {
    const rank = strictNum(h.rank);
    const percentage = strictNum(h.percentage);
    // A holder row without a real percentage would understate every share built from it.
    if (rank === undefined || percentage === undefined)
      throw new Error("Holder data is incomplete: a row has no rank or percentage.");
    const holder: Holder = { rank, address: String(h.address), percentage };
    if (typeof h.label === "string" && h.label) holder.label = h.label;
    return holder;
  });
  return { holders: list, ref };
}

export async function holdersChart(client: CoinGeckoClient, mint: string, days: "7" | "30" = "30") {
  const { data, ref } = await client.get<{
    data: { attributes: { token_holders_list: [string, unknown][] } };
  }>(`${N}/tokens/{address}/holders_chart`, { address: mint }, { days }, TTL.tokenInfo);
  // Counts are validated here; a null or invalid point is dropped to undefined (Missing), never 0.
  const points: [string, number | undefined][] = (
    data.data?.attributes?.token_holders_list ?? []
  ).map(([at, count]) => {
    const n = typeof count === "number" && Number.isFinite(count) && count >= 0 ? count : undefined;
    return [String(at), n];
  });
  return { points, ref };
}

export interface Trade {
  from: string;
  kind: "buy" | "sell";
  volumeUsd: number;
  at: string;
}

export async function poolTrades(client: CoinGeckoClient, pool: string) {
  const { data, ref } = await client.get<{ data: Res[] }>(
    `${N}/pools/{address}/trades`,
    { address: pool },
    {},
    TTL.price,
  );
  const trades: Trade[] = (data.data ?? [])
    .map((t) => ({
      from: String(t.attributes.tx_from_address ?? ""),
      kind: t.attributes.kind === "sell" ? ("sell" as const) : ("buy" as const),
      volumeUsd: strictNum(t.attributes.volume_in_usd),
      at: String(t.attributes.block_timestamp ?? ""),
    }))
    .filter((t): t is Trade => Boolean(t.from) && t.volumeUsd !== undefined);
  return { trades, ref };
}

export interface MintAuthorities {
  mintAuthority: string | null;
  freezeAuthority: string | null;
  supply: string;
  decimals: number;
}

const SPL_TOKEN_PROGRAMS = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", // SPL Token
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", // Token-2022
]);

export async function mintAuthorities(
  mint: string,
  opts: RpcOptions,
): Promise<{ value: MintAuthorities; ref: CallRef }> {
  const { result, ref } = await rpc<{
    value: {
      owner?: string;
      data?: { parsed?: { type?: string; info?: Record<string, unknown> } } | unknown;
    } | null;
  }>("getAccountInfo", [mint, { encoding: "jsonParsed", commitment: "confirmed" }], opts, { mint });
  const notMint = (why: string) => new Error(`${mint} is not a token mint (${why}).`);
  const account = result.value;
  if (!account) throw notMint("account not found");
  if (!account.owner || !SPL_TOKEN_PROGRAMS.has(account.owner))
    throw notMint("owner is not the SPL Token or Token-2022 program");
  const parsed = (account.data as { parsed?: { type?: string; info?: Record<string, unknown> } })
    ?.parsed;
  if (parsed?.type !== "mint" || !parsed.info) throw notMint(`parsed type is ${parsed?.type}`);
  const info = parsed.info;
  // null means renounced, but only when the field is really there; absent means we cannot tell.
  const authority = (k: "mintAuthority" | "freezeAuthority") => {
    const v = info[k];
    if (v === null) return null;
    if (typeof v === "string" && v) return v;
    throw notMint(`${k} missing`);
  };
  const mintAuthority = authority("mintAuthority");
  const freezeAuthority = authority("freezeAuthority");
  if (typeof info.supply !== "string" || typeof info.decimals !== "number")
    throw notMint("supply or decimals missing");
  return {
    value: { mintAuthority, freezeAuthority, supply: info.supply, decimals: info.decimals },
    ref,
  };
}
