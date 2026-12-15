import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { memoFor, reportHash } from "../lib/anchor";
import { ATTRIBUTION } from "../lib/attribution";
import type { Brief } from "../lib/brief";
import { viewOf } from "../lib/legacy";
import { confirmAndStoreAnchor } from "../lib/server/anchor-save";
import { saveReport } from "../lib/server/save";
import { listDates, readReport, tryWriteAnchor } from "../lib/server/store";
import { checkVerifyLink, parseVerifyQuery } from "../lib/server/verify-link";

const MINT = "MintMintMintMintMintMintMintMintMintMintMint";
const SIG = "5".repeat(88);
const brief = (n: string) =>
  ({
    version: 1,
    mint: MINT,
    asOf: "2026-12-12T07:00:00Z",
    sections: [],
    figures: {},
    narrativeTemplate: n,
    attribution: ATTRIBUTION,
    narrative: n,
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

describe("verify by URL", () => {
  const a = brief("a");
  const hash = reportHash(a);

  it("verifies when the Memo equals this report's memo", async () => {
    expect(parseVerifyQuery({ hash, sig: SIG })).toEqual({ hash, sig: SIG });
    expect(await checkVerifyLink(a, SIG, rpcWith(memoFor(a)))).toMatchObject({
      state: "verified",
    });
  });

  it("says the signature does not anchor this report on a wrong memo", async () => {
    for (const memo of [memoFor(brief("b")), "other", null])
      expect(await checkVerifyLink(a, SIG, rpcWith(memo))).toMatchObject({ state: "mismatch" });
  });

  it("flags malformed params and treats none as none", () => {
    expect(parseVerifyQuery({})).toBe("none");
    expect(parseVerifyQuery({ hash: "zz", sig: SIG })).toBe("malformed");
    expect(parseVerifyQuery({ hash, sig: "0OIl" })).toBe("malformed");
    expect(parseVerifyQuery({ hash })).toBe("malformed");
    expect(parseVerifyQuery({ hash: [hash], sig: SIG })).toBe("malformed");
  });

  it("reports unreadable (not mismatch) when the RPC throws", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const rpc = {
      rpcUrl: "x",
      fetch: (async () => {
        throw new Error("down");
      }) as unknown as typeof fetch,
    };
    expect(await checkVerifyLink(a, SIG, rpc)).toMatchObject({ state: "unreadable" });
    err.mockRestore();
  });
});

describe("read-only filesystem", () => {
  it("returns persisted:false instead of failing", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tr-"));
    const a = brief("ro");
    saveReport(a, dir);
    const hash = reportHash(a);
    for (const code of ["EROFS", "EACCES", "EPERM"]) {
      vi.resetModules();
      vi.doMock("node:fs", async (orig) => ({
        ...(await orig<typeof import("node:fs")>()),
        writeFileSync: () => {
          throw Object.assign(new Error(code), { code });
        },
      }));
      const store = await import("../lib/server/store");
      const save = await import("../lib/server/anchor-save");
      expect(store.tryWriteAnchor(MINT, "2026-12-12", hash, SIG, dir).persisted).toBe(false);
      const r = await save.confirmAndStoreAnchor(
        { mint: MINT, date: "2026-12-12", reportHash: hash, signature: SIG },
        rpcWith(memoFor(a)),
        dir,
      );
      expect(r).toMatchObject({ ok: true, persisted: false });
      vi.doUnmock("node:fs");
    }
  });

  it("persists when writable", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tr-"));
    const a = brief("rw");
    saveReport(a, dir);
    const r = await confirmAndStoreAnchor(
      { mint: MINT, date: "2026-12-12", reportHash: reportHash(a), signature: SIG },
      rpcWith(memoFor(a)),
      dir,
    );
    expect(r).toMatchObject({ ok: true, persisted: true });
    expect(tryWriteAnchor(MINT, "2026-12-12", reportHash(a), SIG, dir).persisted).toBe(true);
  });
});

describe("legacy reports", () => {
  it("lists, loads, renders and hashes the stored JSON unchanged", () => {
    const dir = mkdtempSync(join(tmpdir(), "tr-"));
    mkdirSync(join(dir, MINT));
    const legacy = {
      version: 1,
      mint: MINT,
      asOf: "2026-12-10T07:00:00Z",
      sections: [],
      figures: {},
      narrative: "Price is up.",
      narrativeSource: "template",
      callLog: [],
    };
    const file = join(dir, MINT, "2026-12-10.json");
    const text = `${JSON.stringify(legacy, null, 2)}\n`;
    writeFileSync(file, text);
    saveReport(brief("new"), dir);

    expect(listDates(MINT, dir)).toEqual(["2026-12-12", "2026-12-10"]);
    const loaded = readReport(MINT, "2026-12-10", undefined, dir) as Brief;
    expect(loaded.narrative).toBe("Price is up.");
    expect(loaded).toEqual(legacy);
    const h = reportHash(loaded);
    expect(readReport(MINT, "2026-12-10", h, dir)).toEqual(legacy);
    expect(readReport(MINT, "2026-12-10", "a".repeat(64), dir)).toBeUndefined();
    const view = viewOf(loaded);
    expect(view).toMatchObject({ legacy: true, template: undefined, narrative: "Price is up." });
    expect(view.attribution).toEqual(ATTRIBUTION);
    expect(viewOf(brief("x")).legacy).toBe(false);
    expect(readFileSync(file, "utf8")).toBe(text); // never rewritten
  });
});
