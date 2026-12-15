import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

// check-server-boundary sets NEXT_DIST_DIR so its intentionally failing build stays out of .next.
const configPath = join(import.meta.dirname, "..", "next.config.ts");

describe("next.config NEXT_DIST_DIR", () => {
  afterEach(() => {
    delete process.env.NEXT_DIST_DIR;
  });

  it("uses the default distDir when NEXT_DIST_DIR is unset", async () => {
    delete process.env.NEXT_DIST_DIR;
    const { default: config } = await import(`${configPath}?unset`);
    expect(config.distDir).toBeUndefined();
  });

  it("writes into NEXT_DIST_DIR when it is set", async () => {
    process.env.NEXT_DIST_DIR = ".next-boundary-check-test";
    const { default: config } = await import(`${configPath}?set`);
    expect(config.distDir).toBe(".next-boundary-check-test");
  });
});
