import { figure } from "@long-tail/core";
import { CoinGeckoClient } from "@long-tail/core/server";
import { describe, expect, it, vi } from "vitest";
import { canonicalJson, memoFor, reportHash, verifyReport } from "../lib/anchor";
import { type Brief, buildBrief } from "../lib/brief";
import { LEXICON, outOfLexicon, renderNarrative, ungroundedNumbers } from "../lib/grounding";
import { equalSizeTrades, largestGap, roundTripWallets } from "../lib/signals";
import { unapprovedSentences } from "../lib/templates";

const MINT = "MintMintMintMintMintMintMintMintMintMintMint";
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const json = (v: unknown) => new Response(JSON.stringify(v));

// Synthetic response shapes (not real market data).
function fakeFetch(
  opts: {
    failHolders?: boolean;
    failPools?: boolean;
    holderList?: unknown[];
    account?: unknown;
    pool?: Record<string, unknown>;
  } = {},
) {
  const t0 = Date.parse("2026-12-12T10:00:00Z");
  const trades = [
    ...Array.from({ length: 6 }, (_, i) => ({
      attributes: {
        tx_from_address: `W${i}`,
        kind: "buy",
        volume_in_usd: "100.00",
        block_timestamp: new Date(t0 + i * 1000).toISOString(),
      },
    })),
    {
      attributes: {
        tx_from_address: "BOT",
        kind: "buy",
        volume_in_usd: "55",
        block_timestamp: new Date(t0).toISOString(),
      },
    },
    {
      attributes: {
        tx_from_address: "BOT",
        kind: "sell",
        volume_in_usd: "54",
        block_timestamp: new Date(t0 + 120_000).toISOString(),
      },
    },
  ];
  return vi.fn(async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    const body = String(init?.body ?? "");
    if (body.includes("getAccountInfo")) {
      return json({
        result: {
          value: opts.account ?? {
            owner: TOKEN_PROGRAM,
            data: {
              parsed: {
                type: "mint",
                info: { mintAuthority: null, freezeAuthority: "FRZ", supply: "1000", decimals: 6 },
              },
            },
          },
        },
      });
    }
    if (u.includes("/top_holders")) {
      if (opts.failHolders) return new Response("", { status: 404 });
      return json({
        data: {
          attributes: {
            holders: Array.from({ length: 12 }, (_, i) => ({
              rank: i + 1,
              address: `H${i}`,
              percentage: i === 0 ? "20" : "4",
            })),
          },
        },
      });
    }
    if (u.includes("/holders_chart"))
      return json({
        data: {
          attributes: {
            token_holders_list: opts.holderList ?? [
              ["2026-11-12T00:00:00Z", 1000],
              ["2026-12-12T00:00:00Z", 1100],
            ],
          },
        },
      });
    if (u.includes("/trades")) return json({ data: trades });
    if (u.includes("/pools")) {
      if (opts.failPools) return new Response("", { status: 404 });
      return json({
        data: [
          {
            id: "solana_P1",
            attributes: {
              address: "P1",
              name: "TOK/USDC",
              reserve_in_usd: "500000",
              base_token_price_usd: "1.00",
              quote_token_price_usd: "1",
              price_change_percentage: { h24: "-3.25" },
              volume_usd: { h24: "90000" },
              ...opts.pool,
            },
            relationships: {
              base_token: { data: { id: `solana_${MINT}` } },
              dex: { data: { id: "raydium" } },
            },
          },
          {
            id: "solana_P2",
            attributes: {
              address: "P2",
              name: "SOL/TOK",
              reserve_in_usd: "20000",
              base_token_price_usd: "150",
              quote_token_price_usd: "1.03",
            },
            relationships: { base_token: { data: { id: "solana_SOL" } } },
          },
        ],
      });
    }
    if (u.includes(`/tokens/${MINT}`))
      return json({
        data: {
          attributes: {
            name: "Token",
            symbol: "TOK",
            price_usd: "1.01",
            fdv_usd: "10000000",
            volume_usd: { h24: "100000" },
          },
        },
      });
    return new Response("nope", { status: 404 });
  }) as unknown as typeof fetch;
}

function deps(f: typeof fetch) {
  const client = new CoinGeckoClient({ apiKey: "k", fetch: f, sleep: async () => {} });
  return {
    client,
    rpc: { rpcUrl: "https://rpc.test", fetch: f, log: client.log },
    now: () => new Date("2026-12-12T12:00:00Z"),
  };
}

describe("buildBrief", () => {
  it("builds every section with sourced figures and a grounded narrative", async () => {
    const brief = await buildBrief(MINT, deps(fakeFetch()));
    expect(brief.symbol).toBe("TOK");
    expect(brief.sections.map((s) => [s.id, s.status])).toEqual([
      ["price", "ok"],
      ["liquidity", "ok"],
      ["holders", "ok"],
      ["authorities", "ok"],
      ["trading", "ok"],
    ]);
    expect(brief.figures.priceGap?.figure.value).toBeCloseTo(3);
    expect(brief.figures.top10Share?.figure.value).toBeCloseTo(56);
    expect(brief.figures.holderChange30d?.figure.value).toBeCloseTo(10);
    expect(brief.figures.mintAuthority?.figure.value).toBe("renounced");
    expect(brief.figures.roundTripWallets?.figure.value).toBe(1);
    expect(brief.figures.equalSizeTrades?.figure.value).toBe(6);
    for (const f of Object.values(brief.figures))
      expect(f.figure.sources.length).toBeGreaterThan(0);
    expect(ungroundedNumbers(brief.narrativeTemplate, brief.figures)).toEqual([]);
    expect(renderNarrative(brief.narrativeTemplate, brief.figures)).toBe(brief.narrative);
    expect(brief.narrative).toContain("$1.01");
    expect(brief.narrative).toContain("it fell 3.3% over the last day");
    expect(brief.missingFigures).toBeUndefined();
    expect(brief.narrative).toContain("What to watch");
    expect(brief.attribution.text).toContain("CoinGecko");
    expect(brief.attribution.text).toContain("GeckoTerminal");
    expect(brief.attribution.links.coingecko).toMatch(/^https:\/\/www\.coingecko\.com/);
  });

  it("keeps price and volume when only the pools request fails", async () => {
    const brief = await buildBrief(MINT, deps(fakeFetch({ failPools: true })));
    const price = brief.sections.find((s) => s.id === "price");
    expect(price?.status).toBe("ok");
    expect(price?.figureIds).toEqual(["price", "volume24h", "fdv"]);
    expect(brief.figures.change24h).toBeUndefined();
    expect(brief.missingFigures?.change24h?.missing).toMatchObject({
      kind: "missing",
      reason: "upstream_error",
    });
    expect(price?.summary).toContain("$1.01");
    expect(price?.summary).toContain("unavailable");
    expect(ungroundedNumbers(brief.narrativeTemplate, brief.figures)).toEqual([]);
    expect(brief.narrative).toContain("$100.0K traded");
  });

  it("ships the rest when one section fails", async () => {
    const brief = await buildBrief(MINT, deps(fakeFetch({ failHolders: true })));
    const holders = brief.sections.find((s) => s.id === "holders");
    expect(holders?.status).toBe("unavailable");
    expect(brief.sections.filter((s) => s.status === "ok")).toHaveLength(4);
  });

  it("uses a model narrative only when every number is grounded, retrying once", async () => {
    const d = deps(fakeFetch());
    const narrator = vi
      .fn()
      .mockResolvedValueOnce("The token trades at $9.99 today.")
      .mockResolvedValueOnce(
        "Price {{fig:price}}; it {{chg:change24h}} over the last day in the deepest pool, with {{fig:volume24h}} traded.",
      );
    const brief = await buildBrief(MINT, { ...d, narrator });
    expect(narrator).toHaveBeenCalledTimes(2);
    expect(brief.narrativeSource).toBe("model");
    expect(brief.narrative).toContain("Price $1.01;");
  });

  it("falls back to the template when the model keeps inventing numbers", async () => {
    const narrator = vi.fn().mockResolvedValue("Up 400% this week.");
    const brief = await buildBrief(MINT, { ...deps(fakeFetch()), narrator });
    expect(brief.narrativeSource).toBe("template");
  });
});

describe("closed sentence set", () => {
  it.each([
    "Price today is under the price last month.",
    "This token is safe.",
    "Price {{fig:price}}. This token is safe.",
  ])("rejects %s", (t) => expect(unapprovedSentences(t).length).toBeGreaterThan(0));

  it("accepts approved sentences across whitespace and the watch lead", () => {
    expect(
      unapprovedSentences("Daily brief.\n  See the figure table for the sourced numbers."),
    ).toEqual([]);
    expect(
      unapprovedSentences(
        "What to watch: Investors will ask when the remaining authority will be renounced.",
      ),
    ).toEqual([]);
  });

  it("falls back when narrator text is made of allowed words but no approved sentence", async () => {
    const narrator = vi.fn().mockResolvedValue("Price today is under the price last month.");
    const brief = await buildBrief(MINT, { ...deps(fakeFetch()), narrator });
    expect(brief.narrativeSource).toBe("template");
    expect(brief.narrative).not.toContain("last month.");
  });

  it("accepts every deterministic brief", async () => {
    const scenarios = [{}, { failHolders: true }, { failPools: true }, { holderList: [] }];
    for (const o of scenarios) {
      const brief = await buildBrief(MINT, deps(fakeFetch(o)));
      expect(unapprovedSentences(brief.narrativeTemplate)).toEqual([]);
      expect(brief.narrativeTemplate).not.toBe(
        "Daily brief. See the figure table for the sourced numbers.",
      );
      // A section that used an unapproved sentence would turn "unavailable" with a grounding reason.
      for (const sec of brief.sections) expect(sec.reason ?? "").not.toContain("grounding check");
    }
  });
});

describe("grounding", () => {
  const REF = { endpoint: "/x", params: {}, at: "2026-12-12T00:00:00Z" } as never;
  const figures = {
    price: { label: "Price", format: "usd" as const, figure: figure(1.01, "USD", [REF]) },
    gap: { label: "Gap", format: "pct" as const, figure: figure(3, "pct", [REF]) },
    up: { label: "Up", format: "pct" as const, change: true, figure: figure(12.44, "pct", [REF]) },
    down: {
      label: "Down",
      format: "pct" as const,
      change: true,
      figure: figure(-3.06, "pct", [REF]),
    },
    flat: {
      label: "Flat",
      format: "pct" as const,
      change: true,
      figure: figure(0.01, "pct", [REF]),
    },
  };
  const bad = (t: string) => expect(ungroundedNumbers(t, figures).length).toBeGreaterThan(0);

  it("accepts prose that only references figures by placeholder", () => {
    const t = "Price {{fig:price}}, gap {{fig:gap}} between pools.";
    expect(ungroundedNumbers(t, figures)).toEqual([]);
    expect(renderNarrative(t, figures)).toBe("Price $1.01, gap 3.0% between pools.");
  });

  it("renders direction and size for {{chg:id}} from the figure's own value", () => {
    const t = "Volume {{chg:up}}, price {{chg:down}}, gap {{chg:flat}}.";
    expect(ungroundedNumbers(t, figures)).toEqual([]);
    expect(renderNarrative(t, figures)).toBe("Volume rose 12.4%, price fell 3.1%, gap was flat.");
  });

  it.each([
    "Price rose (by {{fig:gap}}) today.",
    "Price rose, by {{fig:gap}}, today.",
    "Price rose \u2014 by {{fig:gap}} \u2014 today.",
    "Price rose \u2013 {{fig:gap}} today.",
    "Price rose [by {{fig:gap}}] today.",
    "Price (rose) by {{fig:gap}} today.",
  ])("rejects movement wording split from {{fig:}} by punctuation: %s", (t) => bad(t));

  it.each([
    "Price rose\nby {{fig:gap}} today.",
    "Price rose\r\nby {{fig:gap}} today.",
    "Price rose\n  by {{fig:gap}} today.",
    "Price   rose  \n\t by   {{fig:gap}} today.",
    "Price {{fig:price}}\nfell.",
    "Holders are up\r{{fig:gap}}.",
    "Price went down\nbelow {{fig:price}}.",
  ])("rejects movement wording split from {{fig:}} by a soft line break: %j", (t) => bad(t));

  it("still ends a clause at a paragraph break or list item", () => {
    expect(ungroundedNumbers("Pools differ\n\nGap {{fig:gap}}.", figures)).toEqual([]);
    expect(ungroundedNumbers("Pools differ\r\n\r\nGap {{fig:gap}}.", figures)).toEqual([]);
    expect(ungroundedNumbers("Pools differ\n- Gap {{fig:gap}}", figures)).toEqual([]);
  });

  it.each([
    "Price {{fig:price}}, broken down by pool below.",
    "Gap {{fig:gap}}; set up as pools.",
    "Price {{fig:price}}, a top-down view of pools.",
    "Pools break down as follows: gap {{fig:gap}}.",
    "Pool details are listed down below, gap {{fig:gap}}.",
  ])("accepts unrelated direction idioms: %s", (t) => {
    expect(ungroundedNumbers(t, figures)).toEqual([]);
  });

  it.each([
    "Price rose.",
    "Price is up.",
    "Price fell.",
    "Volume gained today.",
    "Price dropped and surged.",
    "Price rose {{chg:down}}.",
    "Price fell {{chg:up}}.",
    "Price is up {{chg:up}}.",
    "Volume rose; gap {{fig:gap}}, price {{fig:price}}.",
  ])("rejects movement or direction wording regardless of placeholders: %s", (t) => bad(t));

  it.each([
    "Price went up to {{fig:price}}.",
    "Price recovered.",
    "Price crashed.",
    "Price rebounded strongly.",
    "Price rocketed.",
    "Price is bullish.",
    "Price eased.",
    "Holders are up to {{fig:price}}.",
    "Gaps differ by up to {{fig:gap}} and price rose.",
  ])("rejects movement missed by a word list: %s", (t) => bad(t));

  it.each([
    "Price has broken down by {{fig:gap}} today.",
    "Price has broken down below {{fig:price}}.",
    "Price has broken down.",
    "Price went down below {{fig:price}}.",
    "Price is down below {{fig:price}}.",
  ])("rejects movement idioms that describe price: %s", (t) => bad(t));

  it.each([
    "Pools differ by up\nto {{fig:price}}, per pool.",
    "Pools differ by up  to {{fig:price}}, per pool.",
    "Pool sizes range up\r\nto {{fig:price}}, per pool.",
    "Pools differ by up \t\n to {{fig:price}}, per pool.",
    "Liquidity is broken down by pool.",
    "Liquidity is broken\n down  by source.",
    "Liquidity is broken down by venue, gap {{fig:gap}}.",
    "Details are listed down below.",
  ])("accepts up to across whitespace and non-movement idioms: %j", (t) => {
    expect(ungroundedNumbers(t, figures)).toEqual([]);
  });

  it("still accepts up to and a valid brief sentence", () => {
    expect(ungroundedNumbers("Pools differ by up to {{fig:price}}, per pool.", figures)).toEqual(
      [],
    );
    expect(
      ungroundedNumbers("Price {{fig:price}} (gap {{fig:gap}}), volume {{chg:up}}.", figures),
    ).toEqual([]);
  });

  it("accepts ordinary prose, including once as a time word", () => {
    const t = "Once the pool is thin, a single pool holds most of the supply.";
    expect(ungroundedNumbers(t, figures)).toEqual([]);
  });

  it.each([
    "Volume rose tenfold.",
    "Volume doubled.",
    "Supply was halved.",
    "Holders: twenty-five wallets.",
    "A dozen wallets.",
    "Twice the size.",
    "Up 3x.",
    "Up x3.",
    "Up 10x.",
    "Up x10.",
    "The second-largest pool.",
    "The first pool.",
    "Thirds of the supply.",
    "A third of holders.",
    "A quarter of volume.",
    "Triple the volume, quadrupled again.",
    "Single-digit holders.",
    "A hundredfold gain.",
    "Nineteenth wallet; thirtieth trade; hundredth holder.",
    "A couple of wallets, a pair of pools, a score of trades.",
    "Phase II of the plan.",
    "Chapter XIV.",
    "Twenty five wallets.",
    "Price {{chg:unknown}}.",
    "Price {{chg:price}}.",
    "Price {{chg:gap}}.",
    "Price {{fig:up}}.",
    "Volume sextupled.",
    "Septupled, octupled, nonupled, decupled, centupled.",
    "A sextuple gain.",
    "There are nought holders.",
    "Naught, nil, zero or zilch holders.",
    "A gross of pools and a myriad of wallets.",
    "A lakh and a crore.",
  ])("rejects %s", (t) => bad(t));

  it("allows direction supplied by {{chg:}} alone", () => {
    const t =
      "Price {{chg:down}}. The gap is {{fig:gap}}; holders {{chg:up}}. Gaps differ by up to {{fig:gap}}.";
    expect(ungroundedNumbers(t, figures)).toEqual([]);
  });

  it("keeps legitimate prose with none-style words", () => {
    expect(ungroundedNumbers("None of the pools is deep; nothing is unusual.", figures)).toEqual(
      [],
    );
  });

  it.each([
    "Price skyrocketed.",
    "Price nosedived.",
    "Price went parabolic.",
    "Price {{fig:price}} and the token pumped.",
    "Holders capitulated.",
  ])("rejects words outside the closed lexicon: %s", (t) => {
    expect(ungroundedNumbers(t, figures).length).toBeGreaterThan(0);
  });

  it("names the offending word in the result", () => {
    expect(ungroundedNumbers("Price skyrocketed.", figures)).toContain("skyrocketed");
    expect(ungroundedNumbers("Price went parabolic.", figures)).toContain("parabolic");
  });

  it("keeps movement and direction words out of the lexicon", () => {
    for (const w of ["up", "down", "rose", "fell", "went", "rise", "fall", "gain", "drop", "surge"])
      expect(LEXICON.has(w)).toBe(false);
  });

  it.each([
    "Price is nine million dollars.",
    "Up twenty-one percent.",
    "Roughly a dozen wallets, half the supply.",
    "Worth €1 million.",
    "Down 1 percent.",
    "Up 1%.",
    'The "99" wallets moved.',
    "It rose 5k and 2m and 3bn.",
    "Doubled and tripled.",
    "A billion in volume.",
    "Price {{fig:price}}%.",
    "Price {{fig:price}} million.",
    "Price rose {{fig:gap}} today.",
    "Price {{fig:price}} fell.",
    "Holders are up {{fig:gap}}.",
    "The gap dropped to {{fig:gap}}",
    "There are {{fig:gap}}{{fig:gap}} holders.",
    "There are {{fig:gap}}.{{fig:gap}} holders.",
    "There are {{fig:gap}}{{chg:up}} holders.",
    "Price €{{fig:price}}.",
    "Gap {{fig:gap}}k.",
    "Price {{fig:unknown}}.",
    "Price {{fig:price}.",
    "Price ٣ today.",
    "Price ½ today.",
  ])("rejects %s", (t) => bad(t));
});

describe("shipped templates stay inside the lexicon", () => {
  // Phrases that no fake scenario reaches (single pool, wash-trading watch, model-free fallback).
  const LITERALS = [
    "Daily brief. See the figure table for the sourced numbers.",
    "Only a single pool is deep enough to compare prices.",
    "Pattern seen that can indicate wash trading; check the wallets before drawing conclusions.",
    "Nothing unusual to watch today. What to watch:",
    "Not available in this run.",
  ];
  const scenarios = [
    {},
    { failHolders: true },
    { failPools: true },
    { holderList: [] },
    {
      account: {
        owner: TOKEN_PROGRAM,
        data: {
          parsed: {
            type: "mint",
            info: { mintAuthority: "MINT", freezeAuthority: null, supply: "1", decimals: 6 },
          },
        },
      },
    },
    {
      account: {
        owner: TOKEN_PROGRAM,
        data: {
          parsed: {
            type: "mint",
            info: { mintAuthority: null, freezeAuthority: null, supply: "1", decimals: 6 },
          },
        },
      },
    },
  ];

  it("accepts every word of every section and narrative template", async () => {
    for (const o of scenarios) {
      const brief = await buildBrief(MINT, deps(fakeFetch(o)));
      // The template holds every section's raw prose with {{}} placeholders still in place.
      const prose = brief.narrativeTemplate;
      expect(brief.narrativeSource).toBe("template");
      expect(brief.narrativeTemplate).not.toBe(
        "Daily brief. See the figure table for the sourced numbers.",
      );
      expect(
        outOfLexicon(prose.replace(/\{\{[^}]*\}\}/g, " ").replace(/differ by up to/g, "differ")),
      ).toEqual([]);
    }
  });

  it("accepts the literal phrases the scenarios do not reach", () => {
    for (const t of LITERALS) expect(outOfLexicon(t)).toEqual([]);
  });
});

describe("holder history validation", () => {
  it.each([[null], [-5], ["abc"], [Number.NaN]])(
    "treats an invalid latest count %j as Missing, not 0 holders",
    async (bad) => {
      const holderList = [
        ["2026-11-12T00:00:00Z", 1000],
        ["2026-12-12T00:00:00Z", bad],
      ];
      const brief = await buildBrief(MINT, deps(fakeFetch({ holderList })));
      expect(brief.figures.holderCount).toBeUndefined();
      expect(brief.figures.holderChange30d).toBeUndefined();
      expect(brief.missingFigures?.holderCount).toBeDefined();
    },
  );

  it("treats an invalid first count as a Missing change", async () => {
    const holderList = [
      ["2026-11-12T00:00:00Z", null],
      ["2026-12-12T00:00:00Z", 1100],
    ];
    const brief = await buildBrief(MINT, deps(fakeFetch({ holderList })));
    expect(brief.figures.holderCount?.figure.value).toBe(1100);
    expect(brief.figures.holderChange30d).toBeUndefined();
  });
});

describe("sources", () => {
  const run = (f: typeof fetch) => buildBrief(MINT, deps(f));
  const authority = async (brief: Brief) =>
    brief.sections.find((s) => s.id === "authorities") as Brief["sections"][number];

  it("refuses a token account instead of reporting renounced authorities", async () => {
    const account = {
      owner: TOKEN_PROGRAM,
      data: { parsed: { type: "account", info: { mint: "M", owner: "O", tokenAmount: {} } } },
    };
    const s = await authority(await run(fakeFetch({ account })));
    expect(s.status).toBe("unavailable");
    expect(s.reason).toContain("not a token mint");
  });

  it("refuses wrong owner and missing authority fields", async () => {
    const info = { supply: "1", decimals: 6 };
    const wrongOwner = { owner: "Other", data: { parsed: { type: "mint", info } } };
    const noFields = { owner: TOKEN_PROGRAM, data: { parsed: { type: "mint", info } } };
    for (const account of [wrongOwner, noFields]) {
      const s = await authority(await run(fakeFetch({ account })));
      expect(s.status).toBe("unavailable");
    }
  });

  it("accepts Token-2022 mints", async () => {
    const account = {
      owner: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
      data: {
        parsed: {
          type: "mint",
          info: { mintAuthority: null, freezeAuthority: null, supply: "1", decimals: 6 },
        },
      },
    };
    expect((await authority(await run(fakeFetch({ account })))).status).toBe("ok");
  });

  it("treats null pool fields as missing, not zero", async () => {
    const brief = await run(
      fakeFetch({
        pool: { price_change_percentage: { h24: null }, volume_usd: { h24: "" } },
      }),
    );
    expect(brief.figures.change24h).toBeUndefined();
    const nullReserve = await run(fakeFetch({ pool: { reserve_in_usd: null } }));
    expect(nullReserve.figures.deepestPool?.figure.value).not.toBe(0);
    expect(nullReserve.figures.poolCount?.figure.value).toBe(1);
  });
});

describe("signals", () => {
  it("ignores pools below the reserve floor for gaps", () => {
    const pools = [
      { address: "A", name: "", reserveUsd: 50_000, priceUsd: 1 },
      { address: "B", name: "", reserveUsd: 10, priceUsd: 2 },
    ];
    expect(largestGap(pools)).toBeUndefined();
  });

  it("counts round trips and equal sizes", () => {
    const at = (s: number) => new Date(Date.UTC(2026, 11, 12, 0, 0, s)).toISOString();
    const t = [
      { from: "X", kind: "buy" as const, volumeUsd: 10, at: at(0) },
      { from: "X", kind: "sell" as const, volumeUsd: 10, at: at(30) },
      { from: "Y", kind: "buy" as const, volumeUsd: 10, at: at(0) },
    ];
    expect(roundTripWallets(t)).toBe(1);
    expect(equalSizeTrades(t, 3)).toBe(3);
  });
});

describe("anchor", () => {
  const brief = {
    version: 1,
    mint: MINT,
    asOf: "t",
    sections: [],
    figures: {},
    narrativeTemplate: "n",
    narrative: "n",
    attribution: { text: "a", links: { coingecko: "c", geckoterminal: "g" } },
    narrativeSource: "template",
    callLog: [],
  } as Brief;

  it("hashes canonical JSON independent of key order", () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 3, c: 4 }] })).toBe('{"a":[2,{"c":4,"d":3}],"b":1}');
    const { narrative, ...rest } = brief;
    const reordered = JSON.parse(JSON.stringify({ narrative, ...rest })) as Brief;
    expect(reportHash(reordered)).toBe(reportHash(brief));
    expect(memoFor(brief)).toMatch(new RegExp(`^token-room:v1:${MINT}:[0-9a-f]{64}$`));
  });

  it("verifies the memo and catches an edited report", async () => {
    const memo = memoFor(brief);
    const f = vi.fn(async () =>
      json({
        result: {
          blockTime: 1765540800,
          meta: { err: null },
          transaction: {
            message: {
              accountKeys: [{ pubkey: "F", signer: true }],
              instructions: [{ program: "spl-memo", parsed: `[125] ${memo}` }],
            },
          },
        },
      }),
    ) as unknown as typeof fetch;
    const rpc = { rpcUrl: "https://rpc.test", fetch: f };
    expect(await verifyReport(brief, "SIG", rpc)).toMatchObject({ ok: true });
    const edited = { ...brief, narrative: "edited" };
    expect(await verifyReport(edited, "SIG", rpc)).toMatchObject({
      ok: false,
      reason: expect.stringContaining("changed"),
    });
  });
});
