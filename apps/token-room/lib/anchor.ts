import { createHash } from "node:crypto";
import { buildMemoTx, getTransaction, type RpcOptions, type UnsignedTx } from "@long-tail/core";
import type { Brief } from "./brief";

export const MEMO_PREFIX = "token-room:v1";

/** JSON with sorted keys and no whitespace, so the same report always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export function reportHash(brief: Brief): string {
  return createHash("sha256").update(canonicalJson(brief)).digest("hex");
}

export function memoFor(brief: Brief): string {
  return `${MEMO_PREFIX}:${brief.mint}:${reportHash(brief)}`;
}

/** Unsigned Memo transaction anchoring the report hash; the founder's wallet signs it (US2). */
export function prepareAnchor(
  brief: Brief,
  feePayer: string,
  rpc: RpcOptions,
): Promise<UnsignedTx> {
  return buildMemoTx(memoFor(brief), feePayer, rpc);
}

export interface Verification {
  ok: boolean;
  expected: string;
  found?: string;
  blockTime?: string;
  reason?: string;
}

/** Recomputes the hash and compares it with the memo in `signature`. */
export async function verifyReport(
  brief: Brief,
  signature: string,
  rpc: RpcOptions,
): Promise<Verification> {
  const expected = memoFor(brief);
  const tx = await getTransaction(signature, rpc);
  if (tx.status === "not_found") return { ok: false, expected, reason: "Transaction not found." };
  if (tx.status === "failed")
    return { ok: false, expected, reason: "Transaction failed on chain." };
  // The RPC may prefix parsed memos with a byte length, e.g. "[125] token-room:...".
  const found = tx.memo?.replace(/^\[\d+\]\s*/, "");
  const out: Verification = { ok: found === expected, expected };
  if (found !== undefined) out.found = found;
  if (tx.blockTime) out.blockTime = tx.blockTime;
  if (!out.ok)
    out.reason = found
      ? "The report was changed after it was anchored."
      : "No memo in this transaction.";
  return out;
}
