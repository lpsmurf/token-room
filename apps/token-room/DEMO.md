# Token Room: demo script (under 3 minutes)

For the submission video. Record at 1280×800 or larger, one take per scene.

## Before recording
- Pick one real Solana token with several pools and an active holder base (ideally a token whose
  founder agreed to be shown). Its mint is `<mint>` below.
- Save a report and commit it, so the deployed site has it:
  `pnpm --filter @long-tail/token-room cli brief <mint> --save`, then commit `apps/token-room/reports/`.
- Deploy (see the README's Deploy section) with `NEXT_PUBLIC_SOLANA_CLUSTER=mainnet-beta` and a
  mainnet `SOLANA_RPC_URL`.
- An MCP client with the server added (config snippet in the README's MCP server section).
- A Phantom wallet with a little SOL for the Memo transaction fee.
- A copy of the saved report JSON (`brief.json`) for the tamper scene.

## Script
| Time | On screen | Say |
|---|---|---|
| 0:00 | Home page | "If you run a token, you want the truth about it every morning. And your investors want proof you didn't dress it up." |
| 0:15 | MCP client: "Give me today's brief for `<mint>`" → `get_brief` | "I ask my agent for today's brief. It calls CoinGecko for price, pools, holders and recent trades, and writes the brief." |
| 0:45 | Report page `/r/<mint>`: Price, Liquidity, Holders, Mint and freeze authority, Trading patterns | "Same brief on the report page. Liquidity in each pool, price gaps between pools, top-holder share, and trade patterns that look like wash trading." |
| 1:10 | Hover a figure, open its source | "Every number links to the CoinGecko call that produced it, with the time. The agent can't write a number it didn't fetch: anything ungrounded is dropped." |
| 1:30 | "Proof on Solana" → connect wallet → sign | "Now I anchor it. The report's SHA-256 goes into a Memo transaction. My wallet signs it, the app never touches my keys." |
| 1:50 | "Anchored and verified", open Explorer | "Here it is on Solana Explorer. This verify link is what I send investors." |
| 2:05 | Terminal: edit one figure in `brief.json`, run `cli verify brief.json <signature>` | "If anyone edits one number afterwards..." (fails) "...the hash no longer matches the memo." |
| 2:20 | Restore the figure, verify again | "Put it back, and it verifies." |
| 2:35 | Footer attribution | "Token Room. Daily truth for founders, proof for investors. Data by CoinGecko and GeckoTerminal." |

## Shots to keep as screenshots for the README
1. Report page with sections.
2. A figure's source (endpoint and time).
3. "Proof on Solana" panel showing "Anchored and verified".
4. MCP client output of `get_brief`.
