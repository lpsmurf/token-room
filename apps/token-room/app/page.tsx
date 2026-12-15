import { CoinGeckoAttribution } from "@long-tail/core";
import Link from "next/link";
import { listDates, listMints, readReport } from "../lib/server/store";

export const dynamic = "force-dynamic";

const STEPS = [
  {
    title: "Add your mint",
    body: "Put your token's mint address in watchlist.json. No wallet connection, no sign-up.",
  },
  {
    title: "Get a daily brief",
    body: "Every morning the agent reads price, liquidity, volume and holders from CoinGecko and writes a short brief. Each figure links to the call that produced it.",
  },
  {
    title: "Anchor it on Solana",
    body: "You sign one memo transaction with the report's hash. Anyone with the link can check the report wasn't edited afterwards.",
  },
];

export default function Home() {
  const tokens = listMints().map((mint) => {
    const latest = listDates(mint)[0];
    const brief = latest ? readReport(mint, latest) : undefined;
    return { mint, latest, label: brief?.symbol ?? brief?.name ?? mint };
  });
  const example = tokens[0];
  return (
    <main>
      <section className="hero" aria-labelledby="hero-title">
        <p className="eyebrow">For token founders</p>
        <h1 id="hero-title">Token Room</h1>
        <p className="lede">
          A reporting agent for your own token: a daily brief your holders can trust, every number
          traced to CoinGecko, and each report's hash anchored on Solana so investors can check
          nothing was edited afterwards.
        </p>
        <div className="cta-row">
          {example ? (
            <Link className="cta" href={`/r/${example.mint}`}>
              See an example brief
            </Link>
          ) : null}
          <a className="cta secondary" href="#briefs">
            Latest briefs
          </a>
        </div>
      </section>

      <section aria-labelledby="how-title">
        <h2 id="how-title">How it works</h2>
        <ol className="steps">
          {STEPS.map((s) => (
            <li key={s.title}>
              <strong>{s.title}</strong>
              <span>{s.body}</span>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="why-title">
        <h2 id="why-title">Why holders believe it</h2>
        <ul className="points">
          <li>
            <strong>Grounded figures.</strong> No remembered prices: each number records the
            CoinGecko endpoint and time it came from.
          </li>
          <li>
            <strong>Tamper evident.</strong> The report hash sits in a Solana memo. Change one
            character and the verify link says so.
          </li>
          <li>
            <strong>You sign, the agent prepares.</strong> The agent builds the unsigned
            transaction; your wallet signs it. Nothing is anchored without you.
          </li>
          <li>
            <strong>Honest gaps.</strong> When a source is down, the section says "not available"
            instead of guessing.
          </li>
        </ul>
      </section>

      <section aria-labelledby="agents-title">
        <h2 id="agents-title">For agents</h2>
        <p>
          An MCP server exposes the same tools to any agent: <code>get_brief</code>,{" "}
          <code>list_reports</code>, <code>prepare_anchor</code> and <code>verify_report</code>.
          Start it with <code>pnpm --filter @long-tail/token-room mcp</code>.
        </p>
      </section>

      <section id="briefs" aria-labelledby="briefs-title">
        <h2 id="briefs-title">Latest briefs</h2>
        {tokens.length === 0 ? (
          <p className="muted">
            No reports yet. Run{" "}
            <code>pnpm --filter @long-tail/token-room cli brief &lt;mint&gt; --save</code>.
          </p>
        ) : (
          <ul>
            {tokens.map((t) => (
              <li key={t.mint}>
                <Link href={`/r/${t.mint}`}>{t.label}</Link>{" "}
                <span className="muted">latest {t.latest}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <CoinGeckoAttribution variant="both" className="attribution" />
    </main>
  );
}
