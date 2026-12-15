import { describe, expect, it } from "vitest";
import { fetchJson, shownFor } from "../lib/panel";

describe("shownFor", () => {
  const checked = { signature: "A", value: { ok: true } };
  it("shows a result only for the signature it was checked for", () => {
    expect(shownFor(checked, " A ")).toEqual({ ok: true });
    expect(shownFor(checked, "B")).toBeNull();
    expect(shownFor(null, "A")).toBeNull();
  });
});

describe("fetchJson", () => {
  it("returns the parsed body", async () => {
    const f = (async () => new Response('{"a":1}')) as unknown as typeof fetch;
    expect(await fetchJson("/x", undefined, f)).toEqual({ ok: true, body: { a: 1 } });
  });
  it("turns a network failure into an error instead of rejecting", async () => {
    const f = (async () => {
      throw new TypeError("failed");
    }) as unknown as typeof fetch;
    expect(await fetchJson("/x", undefined, f)).toMatchObject({ ok: false });
  });
  it("turns a non-JSON response into an error instead of rejecting", async () => {
    const f = (async () => new Response("<html>502</html>")) as unknown as typeof fetch;
    expect(await fetchJson("/x", undefined, f)).toMatchObject({ ok: false });
  });
});
