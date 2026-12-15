import type { RpcOptions } from "@long-tail/core";
import { verifyReport } from "../anchor";
import type { Brief } from "../brief";
import { isHash, isSignature } from "./store";

export type LinkCheck =
  | { state: "none" }
  | { state: "malformed" }
  | { state: "verified"; signature: string; blockTime?: string }
  | { state: "mismatch"; signature: string; reason: string }
  | { state: "unreadable"; signature: string };

/** Validates ?hash=&sig= (64-hex, base58) without touching the chain. */
export function parseVerifyQuery(q: {
  hash?: string | string[] | undefined;
  sig?: string | string[] | undefined;
}): { hash: string; sig: string } | "none" | "malformed" {
  if (q.hash === undefined && q.sig === undefined) return "none";
  if (typeof q.hash !== "string" || typeof q.sig !== "string") return "malformed";
  return isHash(q.hash) && isSignature(q.sig) ? { hash: q.hash, sig: q.sig } : "malformed";
}

/** Reads the transaction server-side; verified only if its Memo equals memoFor(brief). No writes. */
export async function checkVerifyLink(
  brief: Brief,
  sig: string,
  rpc: RpcOptions,
): Promise<LinkCheck> {
  try {
    const v = await verifyReport(brief, sig, rpc);
    if (v.ok)
      return {
        state: "verified",
        signature: sig,
        ...(v.blockTime ? { blockTime: v.blockTime } : {}),
      };
    return {
      state: "mismatch",
      signature: sig,
      reason: v.reason ?? "The transaction does not anchor this report.",
    };
  } catch (err) {
    console.error("verify link failed", err instanceof Error ? err.message : err);
    return { state: "unreadable", signature: sig };
  }
}
