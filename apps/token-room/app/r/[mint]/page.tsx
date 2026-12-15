import { CoinGeckoAttribution } from "@long-tail/core";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { reportHash } from "../../../lib/anchor";
import { allow, clientKey, RPC_LIMIT } from "../../../lib/server/rate-limit";
import { rpcUrl } from "../../../lib/server/rpc";
import { listDates, readAnchor, readReport } from "../../../lib/server/store";
import { checkVerifyLink, type LinkCheck, parseVerifyQuery } from "../../../lib/server/verify-link";
import { AnchorPanel } from "../../AnchorPanel";
import { Providers } from "../../providers";
import { ReportView } from "../../ReportView";

export const dynamic = "force-dynamic";

function VerifyBanner({ check }: { check: LinkCheck }) {
  switch (check.state) {
    case "none":
      return null;
    case "verified":
      return (
        <p className="ok">
          Anchored and verified: the Memo in transaction <code>{check.signature}</code> matches this
          report
          {check.blockTime ? `, at ${new Date(check.blockTime).toUTCString()}` : ""}.
        </p>
      );
    case "malformed":
      return (
        <p className="error">
          This verify link is malformed (it needs a 64-character hex hash and a base58 signature).
        </p>
      );
    case "unreadable":
      return (
        <p className="error">Could not read the transaction right now. Reload to try again.</p>
      );
    case "mismatch":
      return <p className="error">This signature does not anchor this report. {check.reason}</p>;
  }
}

export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ mint: string }>;
  searchParams: Promise<{ date?: string; hash?: string; sig?: string }>;
}) {
  const { mint } = await params;
  const { date: wanted, hash: qHash, sig: qSig } = await searchParams;
  const link = parseVerifyQuery({ hash: qHash, sig: qSig });
  const dates = listDates(mint);
  const date = wanted && dates.includes(wanted) ? wanted : dates[0];
  // A verify link names the exact report (by hash); otherwise the day's latest.
  // An unknown hash falls back to the day's latest, so the page can say the link doesn't match
  // instead of a bare 404.
  const brief = date
    ? ((typeof link === "object" ? readReport(mint, date, link.hash) : undefined) ??
      readReport(mint, date))
    : undefined;
  if (!date || !brief) notFound();
  const hash = reportHash(brief);
  let check: LinkCheck = { state: link === "malformed" ? "malformed" : "none" };
  if (typeof link === "object")
    check =
      hash !== link.hash
        ? { state: "mismatch", signature: link.sig, reason: "No saved report has this hash." }
        : allow(`verify-page:${clientKey(await headers())}`, RPC_LIMIT)
          ? await checkVerifyLink(brief, link.sig, { rpcUrl: rpcUrl() })
          : { state: "unreadable", signature: link.sig };
  const anchor = readAnchor(mint, date, hash);
  return (
    <main>
      <p>
        <Link href="/">All tokens</Link>
      </p>
      <VerifyBanner check={check} />
      <ReportView brief={brief} />
      <Providers>
        <AnchorPanel
          key={hash}
          mint={mint}
          reportHash={hash}
          date={date}
          {...(check.state === "verified"
            ? { storedSignature: check.signature }
            : anchor
              ? { storedSignature: anchor.signature }
              : {})}
        />
      </Providers>
      {dates.length > 1 && (
        <nav className="history">
          Earlier reports:{" "}
          {dates.slice(1).map((d) => (
            <Link key={d} href={`/r/${mint}?date=${d}`}>
              {d}
            </Link>
          ))}
        </nav>
      )}
      <CoinGeckoAttribution variant="both" className="attribution" />
    </main>
  );
}
