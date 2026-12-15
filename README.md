# Token Room

A reporting agent for token founders: a daily brief and an investor update with every number traced to CoinGecko and the report hash on Solana.

**Track:** AI Agents · Long Tail hackathon (CoinGecko API × Superteam)
**Live:** https://token-room-two.vercel.app · **Code:** https://github.com/lpsmurf/token-room · **Demo video (≤ 3 min):** coming soon

<p align="center">
  <img src="./docs/assets/screen-home.png" alt="Token Room: a daily brief for your own token, with every number traced to CoinGecko" width="880" />
</p>
<p align="center">
  <img src="./docs/assets/screen-detail.png" alt="A daily brief for JUP, with a source link under every figure" width="430" />
  <img src="./docs/assets/screen-more.png" alt="How Token Room works: add a mint, get a brief, anchor its hash on Solana" width="430" />
</p>

## What it does
Token Room writes a daily brief on a founder's own Solana token: price and volume, liquidity in each
pool and the price gaps between them, top-holder concentration, mint and freeze authority, and trade
patterns that look like wash trading. Every number comes from a logged CoinGecko call, and the
narrative may only use numbers it fetched. The founder anchors each report's hash on Solana with one
wallet signature, so investors can check that nothing was edited afterwards. It runs as an MCP server
for agents, a CLI, and a report page.

Video script: [DEMO.md](DEMO.md). Stories and acceptance tests: `specs/003-token-room/spec.md`.

## Setup
Requirements: Node 22.18+, pnpm 10, a CoinGecko Pro API key (Analyst plan or higher).

```bash
pnpm install
cp .env.example apps/token-room/.env.local   # fill in COINGECKO_API_KEY and the other values
pnpm --filter @long-tail/token-room dev
```

Open http://localhost:3000. Tests run offline: `pnpm test`.

## Environment
See `.env.example`. Every key is read on the server only and never reaches the browser.

Solana cluster: one setting, `NEXT_PUBLIC_SOLANA_CLUSTER` (`mainnet-beta` default, `devnet`, `testnet`). It
drives the wallet's endpoint, Explorer links and the default server RPC. `SOLANA_RPC_URL` (server only)
overrides the server RPC for preparing and verifying; it must be on the same cluster or anchors will fail
to verify. Empty values mean the defaults.

## How CoinGecko API is used
| Endpoint | What it powers |
|---|---|
| `GET /onchain/networks/solana/tokens/{address}` | Price, 24 h volume, FDV |
| `GET /onchain/networks/solana/tokens/{address}/pools` | Liquidity per pool, price gaps between pools, 24 h change |
| `GET /onchain/networks/solana/tokens/{address}/top_holders` | Share held by the largest wallets |
| `GET /onchain/networks/solana/tokens/{address}/holders_chart` | Holder count and its 30-day change |
| `GET /onchain/networks/solana/pools/{address}/trades` | Round-trip and equal-size trade patterns |

Every figure on screen links to the endpoint and time that produced it.

## How Solana is used
- Reads the mint account over RPC: mint authority, freeze authority, supply.
- Anchors each report: the SHA-256 of the report's canonical JSON goes into a Memo
  (`token-room:v1:<mint>:<hash>`), in a transaction the founder's wallet signs. Anyone can re-hash
  the report and compare it with the memo (`verify`). The app never holds a private key.

CLI (reads `apps/token-room/.env.local`):

```bash
pnpm --filter @long-tail/token-room cli brief <mint> --save          # writes reports/<mint>/<date>/<hash>.json
pnpm --filter @long-tail/token-room cli brief <mint> --out brief.json
pnpm --filter @long-tail/token-room cli anchor-tx brief.json <founder wallet>   # prints an unsigned tx
pnpm --filter @long-tail/token-room cli verify brief.json <signature>
```

## Report page
`/r/<mint>` shows the latest saved report: every figure with its source, the narrative, and a
"Proof on Solana" panel. Connect a wallet to anchor the report (the server prepares an unsigned Memo
transaction; the wallet signs and sends it). After the transaction confirms, the page opens a
shareable verify link, `/r/<mint>?date=<date>&hash=<reportHash>&sig=<signature>`. The server reads that
transaction on chain and shows "Anchored and verified" only if its Memo equals the Memo for the report
shown; otherwise "This signature does not anchor this report". The verify link is the proof to share;
it needs no server storage, so it works on Vercel's read-only filesystem. As an optional extra the page
also posts `{reportHash, signature}` to `/api/anchor`, which re-checks the Memo and saves the signature
beside the report when the disk is writable (dev, CLI) and otherwise reports `persisted:false` (not an
error). You can also paste any signature to verify.

Reports are immutable: `reports/<mint>/<date>/<sha256>.json`. Saving a changed report the same day adds a
new file (`latest.json` in that folder points at the newest) and never overwrites an anchored one. The
signature is stored beside its report as `<sha256>.anchor.json` (`{"signature", "reportHash"}`).
Reports saved in the old layout (`reports/<mint>/<date>.json`) are still listed and shown read-only,
never rewritten; they show their stored narrative marked "legacy report" and default CoinGecko attribution.

## MCP server
Add the server to your MCP client's config (the file or settings screen depends on the client):
```json
{
  "mcpServers": {
    "token-room": {
      "command": "pnpm",
      "args": ["--dir", "/path/to/long-tail", "--filter", "@long-tail/token-room", "mcp"]
    }
  }
}
```
Tools: `get_brief` (optionally saves), `list_reports`, `prepare_anchor` (unsigned transaction only),
`verify_report`.

## Deploy (Vercel)
One Vercel project per app, all from this repository. The report page deploys to Vercel; the MCP
server and CLI run locally.

1. New Project → import the repository → **Root Directory** `apps/token-room`. Leave "Include
   files outside the root directory" on (the app builds `packages/core` from source).
2. `vercel.json` in this folder sets the framework, a filtered pnpm install and an ignore step that
   skips a build when nothing in this app, `packages/core` or the lockfile changed.
3. Reports are read from `reports/` and shipped with the server functions. Save at least one report
   with the CLI and commit it before the production deploy, or the home page shows "No reports yet".
   Vercel's filesystem is read-only, so anchors made on the live site are proven by the verify link,
   not saved.
4. Environment variables, names only here:

   | Name | Required | Notes |
   |---|---|---|
   | `SOLANA_RPC_URL` | recommended | Server RPC for preparing and verifying anchors; same cluster as below |
   | `NEXT_PUBLIC_SOLANA_CLUSTER` | optional | `mainnet-beta` (default), `devnet` or `testnet`; public, not a secret |
   | `ENABLE_EXPERIMENTAL_COREPACK` | yes | `1`, so Vercel uses the pnpm version in `packageManager` |

   `COINGECKO_API_KEY` is needed where briefs are built (CLI and MCP server), not by the deployed
   page.

5. Deploy. The Production URL goes in the **Live** line above and in the submission.

## Built during the hackathon
All code was written from 1 Dec 2026 onward. Nothing has been ported so far.

## Attribution
Data provided by [CoinGecko](https://www.coingecko.com/en/api). On-chain data provided by
[GeckoTerminal](https://www.geckoterminal.com).
