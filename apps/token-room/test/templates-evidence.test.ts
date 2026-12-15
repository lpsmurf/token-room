import type { CallRef } from "@long-tail/core";
import { figure } from "@long-tail/core";
import { describe, expect, it } from "vitest";
import type { BriefFigure } from "../lib/brief";
import { eligiblePoolCount } from "../lib/signals";
import { unsupportedSentences } from "../lib/templates";

const REF: CallRef = {
  callId: "c1",
  source: "coingecko",
  endpoint: "/x",
  asOf: "2026-12-12T10:00:00.000Z",
};
const fig = (value: number | string): BriefFigure => ({
  label: "x",
  format: typeof value === "string" ? "text" : "count",
  figure: figure(value, "u", [REF]),
});
const calm = (): Record<string, BriefFigure> => ({
  top10Share: fig(30),
  mintAuthority: fig("renounced"),
  freezeAuthority: fig("renounced"),
  tradesSampled: fig(50),
  roundTripWallets: fig(1),
  equalSizeTrades: fig(2),
  priceGap: fig(1),
  eligiblePools: fig(3),
});
const NOTHING = "Nothing unusual to watch today.";
const SINGLE = "Only a single pool is deep enough to compare prices.";
const rejected = (text: string, f: Record<string, BriefFigure>) =>
  unsupportedSentences(text, f).length > 0;

describe("Nothing unusual needs positive evidence", () => {
  it("accepts when every check is present and normal", () => {
    expect(rejected(NOTHING, calm())).toBe(false);
  });
  it("accepts a provably inapplicable gap (one eligible pool)", () => {
    const { priceGap: _g, ...f } = calm();
    expect(rejected(NOTHING, { ...f, eligiblePools: fig(1) })).toBe(false);
  });
  it.each([
    "top10Share",
    "mintAuthority",
    "freezeAuthority",
    "tradesSampled",
    "roundTripWallets",
    "equalSizeTrades",
  ])("rejects when %s is missing", (id) => {
    const f = calm();
    delete f[id];
    expect(rejected(NOTHING, f)).toBe(true);
  });
  it("rejects when the gap is neither present nor provably inapplicable", () => {
    const { priceGap: _g, ...f } = calm();
    expect(rejected(NOTHING, f)).toBe(true);
    expect(rejected(NOTHING, { ...f, eligiblePools: fig(2) })).toBe(true);
    const { eligiblePools: _e, ...g } = f;
    expect(rejected(NOTHING, g)).toBe(true);
  });
  it("rejects a wide gap even without pool identifiers", () => {
    expect(rejected(NOTHING, { ...calm(), priceGap: fig(5) })).toBe(true);
  });
  it("rejects out-of-range holders, authorities and trading", () => {
    expect(rejected(NOTHING, { ...calm(), top10Share: fig(60) })).toBe(true);
    expect(rejected(NOTHING, { ...calm(), mintAuthority: fig("SomeKey") })).toBe(true);
    expect(rejected(NOTHING, { ...calm(), roundTripWallets: fig(4) })).toBe(true);
    expect(rejected(NOTHING, { ...calm(), equalSizeTrades: fig(11) })).toBe(true);
  });
});

describe("single-pool sentence needs exactly one eligible pool", () => {
  it("accepts one eligible pool and no gap", () => {
    expect(rejected(SINGLE, { eligiblePools: fig(1), poolCount: fig(1) })).toBe(false);
  });
  it("rejects zero, unknown, or several eligible pools", () => {
    expect(rejected(SINGLE, { eligiblePools: fig(0), poolCount: fig(0) })).toBe(true);
    expect(rejected(SINGLE, { poolCount: fig(1) })).toBe(true);
    expect(rejected(SINGLE, { eligiblePools: fig(2), poolCount: fig(2) })).toBe(true);
  });
  it("rejects when a price gap exists", () => {
    expect(rejected(SINGLE, { eligiblePools: fig(1), priceGap: fig(1) })).toBe(true);
  });
  it("counts only pools deep enough and priced", () => {
    const pool = (reserveUsd: number, priceUsd: number) => ({ reserveUsd, priceUsd }) as never;
    expect(eligiblePoolCount([pool(5000, 1), pool(10, 1), pool(5000, 0)])).toBe(1);
    expect(eligiblePoolCount([pool(10, 1)])).toBe(0);
  });
});
