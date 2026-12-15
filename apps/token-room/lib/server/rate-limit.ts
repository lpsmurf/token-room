/**
 * Per-client sliding-window limit for routes that spend the server's Solana RPC (SOLANA_RPC_URL may
 * be a paid endpoint). Lives in one serverless instance's memory, so it caps bursts, not global use.
 */
const hits = new Map<string, number[]>();

export function allow(key: string, limit: number, windowMs = 60_000, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => t > now - windowMs);
  const ok = recent.length < limit;
  if (ok) recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5_000)
    for (const [k, v] of hits) if ((v.at(-1) ?? 0) <= now - windowMs) hits.delete(k);
  return ok;
}

/** The caller's IP as the platform reports it (first x-forwarded-for hop), else "local". */
export function clientKey(headers?: { get(name: string): string | null }): string {
  return headers?.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

/** RPC-backed calls per client per minute. */
export const RPC_LIMIT = 20;
