import { type NextRequest, NextResponse } from "next/server";
import { memoFor, prepareAnchor } from "../../../lib/anchor";
import { readJsonObject } from "../../../lib/server/json-body";
import { allow, clientKey, RPC_LIMIT } from "../../../lib/server/rate-limit";
import { rpcUrl } from "../../../lib/server/rpc";
import { isDate, isHash, isMint, readReport } from "../../../lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Prepares the unsigned Memo transaction for a stored report. Never signs (constitution III). */
export async function POST(req: NextRequest) {
  if (!allow(`anchor-tx:${clientKey(req.headers)}`, RPC_LIMIT))
    return NextResponse.json(
      { error: "Too many requests. Try again in a minute." },
      { status: 429 },
    );
  const body = await readJsonObject(req);
  if (!body) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const s = (k: string) => (typeof body[k] === "string" ? (body[k] as string) : undefined);
  const mint = s("mint") ?? "";
  const date = s("date") ?? "";
  const feePayer = s("feePayer") ?? "";
  const hash = s("reportHash");
  if (
    !isMint(mint) ||
    !isDate(date) ||
    !isMint(feePayer) ||
    (body.reportHash !== undefined && (hash === undefined || !isHash(hash)))
  ) {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const report = readReport(mint, date, hash);
  if (!report) return NextResponse.json({ error: "Report not found." }, { status: 404 });
  try {
    const tx = await prepareAnchor(report, feePayer, { rpcUrl: rpcUrl() });
    return NextResponse.json(
      { ...tx, memo: memoFor(report) },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (err) {
    console.error("anchor-tx failed", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Could not prepare the transaction. Try again." },
      { status: 502 },
    );
  }
}
