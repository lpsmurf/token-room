/**
 * Recorded-shape mock upstreams for the Token Room end-to-end tests (loaded by e2e/intercept.mjs
 * and by the setup that writes the test report). Synthetic values shaped like the CoinGecko
 * onchain and Solana RPC responses in test/brief.test.ts. Not real market data.
 */

export const MINT = "xtRPEK7fnVFHyKkGQAAD54EseJGgPzhb2UrMueEp1eC";
const POOL = "9eUjDyf2w3etQ9Fd4NAhWrjCKXWTdvmw3DANs5FQeV7J";
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const T0 = Date.parse("2026-12-12T10:00:00Z");

const json = (v, status = 200) =>
  new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });

const trades = [
  ...Array.from({ length: 6 }, (_, i) => ({
    attributes: {
      tx_from_address: `Wallet${i}`,
      kind: "buy",
      volume_in_usd: "100.00",
      block_timestamp: new Date(T0 + i * 1000).toISOString(),
    },
  })),
  {
    attributes: {
      tx_from_address: "Bot1",
      kind: "buy",
      volume_in_usd: "55",
      block_timestamp: new Date(T0).toISOString(),
    },
  },
  {
    attributes: {
      tx_from_address: "Bot1",
      kind: "sell",
      volume_in_usd: "54",
      block_timestamp: new Date(T0 + 120_000).toISOString(),
    },
  },
];

function coingecko(url) {
  const p = url.pathname;
  if (p.includes("/top_holders"))
    return json({
      data: {
        attributes: {
          holders: Array.from({ length: 12 }, (_, i) => ({
            rank: i + 1,
            address: `Holder${i}`,
            percentage: i === 0 ? "20" : "4",
          })),
        },
      },
    });
  if (p.includes("/holders_chart"))
    return json({
      data: {
        attributes: {
          token_holders_list: [
            ["2026-11-12T00:00:00Z", 1000],
            ["2026-12-12T00:00:00Z", 1100],
          ],
        },
      },
    });
  if (p.includes("/trades")) return json({ data: trades });
  if (p.endsWith(`/tokens/${MINT}/pools`) || p.includes("/pools"))
    return json({
      data: [
        {
          id: `solana_${POOL}`,
          attributes: {
            address: POOL,
            name: "E2E/USDC",
            reserve_in_usd: "500000",
            base_token_price_usd: "1.00",
            quote_token_price_usd: "1",
            price_change_percentage: { h24: "-3.25" },
            volume_usd: { h24: "90000" },
          },
          relationships: {
            base_token: { data: { id: `solana_${MINT}` } },
            dex: { data: { id: "raydium" } },
          },
        },
      ],
    });
  if (p.endsWith(`/tokens/${MINT}`))
    return json({
      data: {
        attributes: {
          name: "E2E Token",
          symbol: "E2E",
          price_usd: "1.01",
          fdv_usd: "10000000",
          volume_usd: { h24: "100000" },
        },
      },
    });
  return undefined;
}

function rpc(body) {
  const req = JSON.parse(body);
  if (req.method === "getAccountInfo")
    return json({
      jsonrpc: "2.0",
      id: req.id,
      result: {
        value: {
          owner: TOKEN_PROGRAM,
          data: {
            parsed: {
              type: "mint",
              info: {
                mintAuthority: null,
                freezeAuthority: null,
                supply: "10000000000000",
                decimals: 6,
              },
            },
          },
        },
      },
    });
  if (req.method === "getLatestBlockhash")
    return json({
      jsonrpc: "2.0",
      id: req.id,
      result: {
        value: {
          blockhash: "EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N",
          lastValidBlockHeight: 1,
        },
      },
    });
  if (req.method === "getTransaction") return json({ jsonrpc: "2.0", id: req.id, result: null });
  return json({ jsonrpc: "2.0", id: req.id, error: { code: -32601, message: "e2e: no mock" } });
}

export async function handle({ url, body }) {
  if (url.hostname === "pro-api.coingecko.com") return coingecko(url);
  if (url.hostname === "rpc.e2e.test") return rpc(body);
  return undefined;
}

/** A fetch over the mocks, for code that takes `fetch` as an option. */
export const mockFetch = async (input, init) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  const res = await handle({ url, body: init?.body == null ? "" : String(init.body) });
  return res ?? json({ error: "e2e: no mock" }, 599);
};
