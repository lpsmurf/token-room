import { type NextRequest, NextResponse } from "next/server";
import { verifyReport } from "../../../lib/anchor";
import { allow, clientKey, RPC_LIMIT } from "../../../lib/server/rate-limit";
import { rpcUrl } from "../../../lib/server/rpc";
import { isDate, isHash, isMint, isSignature, readReport } from "../../../lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!allow(`verify:${clientKey(req.headers)}`, RPC_LIMIT))
    return NextResponse.json(
      { error: "Too many requests. Try again in a minute." },
      { status: 429 },
    );
  const p = req.nextUrl.searchParams;
  const mint = p.get("mint") ?? "";
  const date = p.get("date") ?? "";
  const signature = p.get("signature") ?? "";
  const hash = p.get("hash") ?? undefined;
  if (
    !isMint(mint) ||
    !isDate(date) ||
    !isSignature(signature) ||
    (hash !== undefined && !isHash(hash))
  ) {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const report = readReport(mint, date, hash);
  if (!report) return NextResponse.json({ error: "Report not found." }, { status: 404 });
  try {
    return NextResponse.json(await verifyReport(report, signature, { rpcUrl: rpcUrl() }));
  } catch (err) {
    console.error("verify failed", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Could not read the transaction. Try again." },
      { status: 502 },
    );
  }
}
