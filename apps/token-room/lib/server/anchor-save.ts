import type { RpcOptions } from "@long-tail/core";
import { reportHash, type Verification, verifyReport } from "../anchor";
import {
  type Anchor,
  isDate,
  isHash,
  isMint,
  isSignature,
  REPORTS_DIR,
  readReport,
  tryWriteAnchor,
} from "./store";

export type AnchorSaveResult =
  | { ok: true; anchor: Anchor; persisted: boolean }
  | { ok: false; status: 400 | 404 | 422; error: string; verification?: Verification };

/**
 * Optionally persists a wallet-sent signature next to its immutable report (skipped, not failed, when
 * the filesystem is read-only: the verify URL is the proof then), but only after the chain shows a
 * Memo with exactly this report's hash. The server never signs; it only reads.
 */
export async function confirmAndStoreAnchor(
  input: { mint?: string; date?: string; reportHash?: string; signature?: string },
  rpc: RpcOptions,
  dir = REPORTS_DIR,
): Promise<AnchorSaveResult> {
  const { mint = "", date = "", reportHash: hash = "", signature = "" } = input;
  if (!isMint(mint) || !isDate(date) || !isHash(hash) || !isSignature(signature))
    return { ok: false, status: 400, error: "Bad request." };
  const report = readReport(mint, date, hash, dir);
  if (!report || reportHash(report) !== hash)
    return { ok: false, status: 404, error: "Report not found." };
  const verification = await verifyReport(report, signature, rpc);
  if (!verification.ok)
    return {
      ok: false,
      status: 422,
      error: verification.reason ?? "The transaction does not anchor this report.",
      verification,
    };
  return { ok: true, ...tryWriteAnchor(mint, date, hash, signature, dir) };
}
