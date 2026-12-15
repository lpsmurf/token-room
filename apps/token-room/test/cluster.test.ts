import { describe, expect, it } from "vitest";
import { clusterFrom, explorerTx, publicRpc } from "../lib/cluster";

describe("cluster config", () => {
  it("defaults to mainnet-beta and rejects unknown names", () => {
    expect(clusterFrom(undefined)).toBe("mainnet-beta");
    expect(clusterFrom("")).toBe("mainnet-beta");
    expect(clusterFrom("devnet")).toBe("devnet");
    expect(() => clusterFrom("mainet")).toThrow();
  });

  it("uses one cluster for RPC and Explorer links", () => {
    expect(publicRpc("devnet")).toContain("devnet");
    expect(explorerTx("SIG", "devnet")).toBe("https://explorer.solana.com/tx/SIG?cluster=devnet");
    expect(explorerTx("SIG", "mainnet-beta")).toBe("https://explorer.solana.com/tx/SIG");
  });
});
