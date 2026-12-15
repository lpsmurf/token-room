import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { memoFor, reportHash } from "../lib/anchor";
import { ATTRIBUTION } from "../lib/attribution";
import type { Brief } from "../lib/brief";
import { confirmAndStoreAnchor } from "../lib/server/anchor-save";
import { saveReport } from "../lib/server/save";
import { readAnchor, readReport } from "../lib/server/store";

const MINT = "MintMintMintMintMintMintMintMintMintMintMint";
const SIG = "5".repeat(88);
const brief = (narrative: string) =>
  ({
    version: 1,
    mint: MINT,
    asOf: "2026-12-12T07:00:00Z",
    sections: [],
    figures: {},
    narrativeTemplate: narrative,
    attribution: ATTRIBUTION,
    narrative,
    narrativeSource: "template",
    callLog: [],
  }) as Brief;

const rpcWith = (memo: string | null) => ({
  rpcUrl: "http://rpc.test",
  fetch: (async () =>
    new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result:
          memo === null
            ? null
            : {
                blockTime: 1_800_000_000,
                meta: { err: null },
                transaction: {
                  message: {
                    accountKeys: [{ pubkey: MINT }],
                    instructions: [{ program: "spl-memo", parsed: memo }],
                  },
                },
              },
      }),
    )) as unknown as typeof fetch,
});

describe("immutable report store", () => {
  it("never overwrites an anchored report when a changed one is saved the same day", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tr-"));
    const a = brief("first");
    const pa = saveReport(a, dir);
    const hashA = reportHash(a);
    const ok = await confirmAndStoreAnchor(
      { mint: MINT, date: "2026-12-12", reportHash: hashA, signature: SIG },
      rpcWith(memoFor(a)),
      dir,
    );
    expect(ok.ok).toBe(true);

    const b = brief("second");
    const pb = saveReport(b, dir);
    expect(pb).not.toBe(pa);
    expect(
      readdirSync(join(dir, MINT, "2026-12-12")).filter((f) => f.endsWith(".json")),
    ).toHaveLength(4);
    // original report and its anchor are intact and still verify; latest points at the new one
    expect(readReport(MINT, "2026-12-12", hashA, dir)?.narrative).toBe("first");
    expect(readAnchor(MINT, "2026-12-12", hashA, dir)?.signature).toBe(SIG);
    expect(readReport(MINT, "2026-12-12", undefined, dir)?.narrative).toBe("second");
    expect(readAnchor(MINT, "2026-12-12", reportHash(b), dir)).toBeUndefined();
    // saving the identical report again is a no-op
    expect(saveReport(a, dir)).toBe(pa);
    expect(readReport(MINT, "2026-12-12", undefined, dir)?.narrative).toBe("first");
  });
});

describe("anchor persistence", () => {
  const setup = () => {
    const dir = mkdtempSync(join(tmpdir(), "tr-"));
    const a = brief("x");
    saveReport(a, dir);
    return { dir, a, hash: reportHash(a) };
  };
  const input = (hash: string, signature = SIG) => ({
    mint: MINT,
    date: "2026-12-12",
    reportHash: hash,
    signature,
  });

  it("rejects malformed inputs without touching RPC", async () => {
    const { dir, hash } = setup();
    const rpc = {
      rpcUrl: "x",
      fetch: (() => {
        throw new Error("no rpc");
      }) as unknown as typeof fetch,
    };
    for (const bad of [
      input("zz"),
      input(hash, "0OIl"),
      input(hash, "not base58 !"),
      { ...input(hash), date: "../x" },
      { ...input(hash), mint: "../etc" },
    ]) {
      const r = await confirmAndStoreAnchor(bad, rpc, dir);
      expect(r).toMatchObject({ ok: false, status: 400 });
    }
  });

  it("404s for an unknown report hash", async () => {
    const { dir } = setup();
    const r = await confirmAndStoreAnchor(input("a".repeat(64)), rpcWith("x"), dir);
    expect(r).toMatchObject({ ok: false, status: 404 });
  });

  it("does not persist when the memo is for another report, missing, or the tx is unknown", async () => {
    const { dir, hash } = setup();
    for (const memo of [memoFor(brief("other")), "unrelated memo", null]) {
      const r = await confirmAndStoreAnchor(input(hash), rpcWith(memo), dir);
      expect(r).toMatchObject({ ok: false, status: 422 });
    }
    expect(readAnchor(MINT, "2026-12-12", hash, dir)).toBeUndefined();
  });

  it("persists a verified signature bound to the report hash, once", async () => {
    const { dir, a, hash } = setup();
    const r = await confirmAndStoreAnchor(input(hash), rpcWith(memoFor(a)), dir);
    expect(r).toMatchObject({ ok: true });
    const file = join(dir, MINT, "2026-12-12", `${hash}.anchor.json`);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ signature: SIG, reportHash: hash });
    const second = await confirmAndStoreAnchor(
      input(hash, "6".repeat(88)),
      rpcWith(memoFor(a)),
      dir,
    );
    expect(second).toMatchObject({ ok: true });
    expect(readAnchor(MINT, "2026-12-12", hash, dir)?.signature).toBe(SIG);
    expect(existsSync(file)).toBe(true);
  });
});
