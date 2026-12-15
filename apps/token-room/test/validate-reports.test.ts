import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CoinGeckoClient } from "@long-tail/core/server";
import { describe, expect, it, vi } from "vitest";
import { reportHash } from "../lib/anchor";
import { type Brief, buildBrief } from "../lib/brief";
import { saveReport } from "../lib/server/save";
import { validateReports } from "../lib/server/validate";

const MINT = "MintMintMintMintMintMintMintMintMintMintMint";
const json = (v: unknown) => new Response(JSON.stringify(v));

// Synthetic responses (not real market data): enough for the price and authority sections.
const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
  const u = String(url);
  if (String(init?.body ?? "").includes("getAccountInfo"))
    return json({
      result: {
        value: {
          owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
          data: {
            parsed: {
              type: "mint",
              info: { mintAuthority: null, freezeAuthority: null, supply: "1", decimals: 6 },
            },
          },
        },
      },
    });
  if (u.includes(`/tokens/${MINT}`) && !u.includes("/pools") && !u.includes("/holders"))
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

async function realBrief(): Promise<Brief> {
  const client = new CoinGeckoClient({ apiKey: "k", fetch: fetchMock, sleep: async () => {} });
  return buildBrief(MINT, {
    client,
    rpc: { rpcUrl: "https://rpc.test", fetch: fetchMock, log: client.log },
    now: () => new Date("2026-12-12T12:00:00Z"),
  });
}

/** Saves `brief` (after `mutate`) the way the CLI does, then lets the test damage the files. */
async function store(mutate?: (b: Brief) => void) {
  const dir = mkdtempSync(join(tmpdir(), "tr-validate-"));
  const brief = await realBrief();
  mutate?.(brief);
  const hash = reportHash(brief);
  const day = join(dir, MINT, "2026-12-12");
  mkdirSync(day, { recursive: true });
  writeFileSync(join(day, `${hash}.json`), `${JSON.stringify(brief, null, 2)}\n`);
  writeFileSync(join(day, "latest.json"), `${JSON.stringify({ hash })}\n`);
  return { dir, brief, hash, day };
}

describe("validateReports", () => {
  it("accepts a report built and saved by the real pipeline", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tr-validate-"));
    const brief = await realBrief();
    expect(brief.figures.price).toBeDefined();
    saveReport(brief, dir);
    expect(validateReports(dir)).toEqual({ reports: 1, problems: [] });
  });

  it("rejects malformed JSON", async () => {
    const { dir, hash, day } = await store();
    writeFileSync(join(day, `${hash}.json`), '{"version": 1, ');
    expect(validateReports(dir).problems.join("\n")).toMatch(/malformed JSON/);
  });

  it("rejects a figure that serialised from Infinity to null", async () => {
    const { dir } = await store((b) => {
      (b.figures.volume24h as { figure: { value: number } }).figure.value =
        Number.POSITIVE_INFINITY;
    });
    const out = validateReports(dir).problems.join("\n");
    expect(out).toMatch(/figures\.volume24h\.figure\.value/);
  });

  it("rejects a figure with no source refs", async () => {
    const { dir } = await store((b) => {
      (b.figures.price as { figure: { sources: unknown[] } }).figure.sources = [];
    });
    expect(validateReports(dir).problems.join("\n")).toMatch(/no source refs/);
  });

  it("rejects a figure whose source is not CoinGecko or the chain", async () => {
    const { dir } = await store((b) => {
      for (const r of b.figures.price?.figure.sources ?? []) r.source = "jupiter";
    });
    expect(validateReports(dir).problems.join("\n")).toMatch(/figure price: no CoinGecko source/);
  });

  it("rejects a narrative with an ungrounded number", async () => {
    const { dir } = await store((b) => {
      b.narrativeTemplate = `${b.narrativeTemplate} Price will reach 5 dollars.`;
      b.narrative = `${b.narrative} Price will reach 5 dollars.`;
    });
    expect(validateReports(dir).problems.join("\n")).toMatch(/narrative is not grounded/);
  });

  it("rejects a section summary that is not its grounded template rendered", async () => {
    const { dir } = await store((b) => {
      (b.sections[0] as { summary: string }).summary = "Price will reach 5 dollars.";
    });
    expect(validateReports(dir).problems.join("\n")).toMatch(
      /section price: summary does not match its template/,
    );
  });

  it("rejects a section whose title was changed under a recomputed hash", async () => {
    const { dir } = await store((b) => {
      (b.sections[0] as { title: string }).title = "Price will reach 5 dollars.";
    });
    expect(validateReports(dir).problems.join("\n")).toMatch(
      /section price: title "Price will reach 5 dollars\." is not the canonical title "Price"/,
    );
  });

  it("rejects a section whose template is ungrounded", async () => {
    const { dir } = await store((b) => {
      const s = b.sections[0] as { summary: string; summaryTemplate: string };
      s.summaryTemplate = "Price will reach 5 dollars.";
      s.summary = s.summaryTemplate;
    });
    expect(validateReports(dir).problems.join("\n")).toMatch(
      /section price: summary is not grounded/,
    );
  });

  it.each(["summary", "watch"] as const)(
    "rejects a %s template that is grounded but not an approved sentence",
    async (field) => {
      const { dir } = await store((b) => {
        const s = b.sections[0] as unknown as Record<string, string>;
        s[`${field}Template`] = "This token is safe.";
        s[field] = "This token is safe.";
      });
      expect(validateReports(dir).problems.join("\n")).toMatch(
        new RegExp(
          `section price: ${field} template is not an approved sentence: "This token is safe\\."`,
        ),
      );
    },
  );

  it("rejects a narrative that is not an approved sentence", async () => {
    const { dir } = await store((b) => {
      b.narrativeTemplate = "This token is safe.";
      b.narrative = "This token is safe.";
    });
    expect(validateReports(dir).problems.join("\n")).toMatch(
      /narrative is not an approved sentence: "This token is safe\."/,
    );
  });

  it("rejects the renounced sentence when the authorities are still set", async () => {
    const { dir } = await store((b) => {
      (b.figures.mintAuthority as { figure: { value: string } }).figure.value = MINT;
      const s = b.sections.find((x) => x.id === "authorities") as {
        summary: string;
        summaryTemplate: string;
      };
      s.summaryTemplate =
        "Mint and freeze authority are both renounced: supply is fixed and accounts cannot be frozen.";
      s.summary = s.summaryTemplate;
      b.narrativeTemplate = s.summaryTemplate;
      b.narrative = s.summaryTemplate;
    });
    const out = validateReports(dir).problems.join("\n");
    expect(out).toMatch(/section authorities: summary states something its figures do not support/);
    expect(out).toMatch(/narrative states something its figures do not support/);
  });

  it("rejects a price sentence that leaves out a figure the report holds", async () => {
    const { dir } = await store((b) => {
      const s = b.sections[0] as { summary: string; summaryTemplate: string };
      s.summaryTemplate = "Price {{fig:price}}.";
      s.summary = "Price $1.01.";
    });
    expect(validateReports(dir).problems.join("\n")).toMatch(
      /section price: summary states something its figures do not support: "Price \{\{fig:price\}\}\."/,
    );
  });

  it("rejects a stored hash that does not match the content", async () => {
    const { dir, brief, hash, day } = await store();
    writeFileSync(
      join(day, `${hash}.json`),
      `${JSON.stringify({ ...brief, symbol: "EDITED" }, null, 2)}\n`,
    );
    expect(validateReports(dir).problems.join("\n")).toMatch(/stored hash does not match/);
  });

  it("rejects a latest pointer to a report that does not exist", async () => {
    const { dir, day } = await store();
    writeFileSync(join(day, "latest.json"), `${JSON.stringify({ hash: "a".repeat(64) })}\n`);
    expect(validateReports(dir).problems.join("\n")).toMatch(/points at missing report/);
  });
});

describe("report builder", () => {
  it("never stores an overflowed figure", async () => {
    const f = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const res = await fetchMock(url, init);
      const body = (await res.clone().text()).replace('"h24":"100000"', '"h24":"1e999"');
      return new Response(body, { status: res.status });
    }) as unknown as typeof fetch;
    const client = new CoinGeckoClient({ apiKey: "k", fetch: f, sleep: async () => {} });
    const brief = await buildBrief(MINT, {
      client,
      rpc: { rpcUrl: "https://rpc.test", fetch: f, log: client.log },
    });
    expect(brief.figures.volume24h).toBeUndefined();
    for (const f of Object.values(brief.figures))
      if (typeof f.figure.value === "number") expect(Number.isFinite(f.figure.value)).toBe(true);
  });
});

describe("report writer", () => {
  it("refuses to save a non-finite figure", async () => {
    const brief = await realBrief();
    (brief.figures.volume24h as { figure: { value: number } }).figure.value = Number.NaN;
    expect(() => saveReport(brief, mkdtempSync(join(tmpdir(), "tr-validate-")))).toThrow(
      /not a finite number/,
    );
  });
});
