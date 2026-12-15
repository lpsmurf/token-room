import { type NextRequest, NextResponse } from "next/server";
import { confirmAndStoreAnchor } from "../../../lib/server/anchor-save";
import { readJsonObject } from "../../../lib/server/json-body";
import { allow, clientKey, RPC_LIMIT } from "../../../lib/server/rate-limit";
import { rpcUrl } from "../../../lib/server/rpc";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Checks a wallet-sent signature's Memo on chain and saves it next to the report when the disk is writable. Never signs. */
export async function POST(req: NextRequest) {
  if (!allow(`anchor:${clientKey(req.headers)}`, RPC_LIMIT))
    return NextResponse.json(
      { error: "Too many requests. Try again in a minute." },
      { status: 429 },
    );
  const body = await readJsonObject(req);
  if (!body) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const str = (k: string) => (typeof body[k] === "string" ? (body[k] as string) : undefined);
  const input: { mint?: string; date?: string; reportHash?: string; signature?: string } = {};
  for (const k of ["mint", "date", "reportHash", "signature"] as const) {
    const v = str(k);
    if (v !== undefined) input[k] = v;
  }
  try {
    const r = await confirmAndStoreAnchor(input, { rpcUrl: rpcUrl() });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json({
      saved: r.persisted,
      persisted: r.persisted,
      signature: r.anchor.signature,
    });
  } catch (err) {
    console.error("anchor save failed", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Could not read the transaction. Try again." },
      { status: 502 },
    );
  }
}
