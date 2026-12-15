import { describe, expect, it } from "vitest";
import { allow, clientKey } from "../lib/server/rate-limit";

describe("rate limit", () => {
  it("caps a client per window and frees the slot afterwards", () => {
    const t = 1_000_000;
    for (let i = 0; i < 3; i++) expect(allow("k1", 3, 60_000, t + i)).toBe(true);
    expect(allow("k1", 3, 60_000, t + 10)).toBe(false);
    expect(allow("k2", 3, 60_000, t + 10)).toBe(true);
    expect(allow("k1", 3, 60_000, t + 60_001)).toBe(true);
  });
  it("keys by the first forwarded hop", () => {
    const h = (v: string | null) => ({ get: () => v });
    expect(clientKey(h("1.2.3.4, 10.0.0.1"))).toBe("1.2.3.4");
    expect(clientKey(h(null))).toBe("local");
  });
});
