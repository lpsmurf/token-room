import { expect, test } from "@playwright/test";

const MINT = "xtRPEK7fnVFHyKkGQAAD54EseJGgPzhb2UrMueEp1eC";
const PAYER = "Gzo6ZkZuMsefpXBxSUvL25KHh53Sp6dzhuv8Xtjo7JpW";

test("home lists the token and opens its brief", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "E2E", exact: true }).click();
  await expect(page.getByRole("heading", { name: /E2E daily brief/, level: 1 })).toBeVisible();
});

test("the brief cites its figures, shows the anchor panel and fits a phone", async ({ page }) => {
  await page.goto(`/r/${MINT}`);
  await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
  expect(await page.getByRole("heading", { level: 2 }).count()).toBeGreaterThanOrEqual(5);
  await expect(page.getByRole("heading", { name: "Proof on Solana" })).toBeVisible();
  await expect(page.getByText(/Data provided by/).first()).toBeVisible();
  await expect(page.getByText(/\/onchain\/networks\/solana/).first()).toBeAttached();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("verify links: malformed and mismatched links say so", async ({ page }) => {
  await page.goto(`/r/${MINT}?hash=abc&sig=xyz`);
  await expect(page.getByText(/This verify link is malformed/)).toBeVisible();
  const sig = "5".repeat(88);
  await page.goto(`/r/${MINT}?hash=${"0".repeat(64)}&sig=${sig}`);
  await expect(page.getByText(/does not anchor this report/)).toBeVisible();
});

test("prepares an unsigned anchor transaction for a stored report", async ({ request }) => {
  const date = "2026-12-12";
  const res = await request.post("/api/anchor-tx", { data: { mint: MINT, date, feePayer: PAYER } });
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.memo).toMatch(new RegExp(`^token-room:v1:${MINT}:[0-9a-f]{64}$`));
  expect(body.base64.length).toBeGreaterThan(100);
  const bad = await request.post("/api/anchor-tx", { data: { mint: MINT, date, feePayer: "x" } });
  expect(bad.status()).toBe(400);
});

test("unknown tokens are a 404", async ({ request }) => {
  expect((await request.get("/r/11111111111111111111111111111111")).status()).toBe(404);
});

test("the narrative renders every placeholder", async ({ page }) => {
  await page.goto(`/r/${MINT}`);
  const narrative = page.locator(".narrative");
  await expect(narrative).toContainText("Daily brief.");
  await expect(narrative).not.toContainText("{{");
  await expect(narrative).toContainText(/fell 3\.3%|down 3\.3%|3\.3%/);
});

test("founder landing page explains the product and fits a phone", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Token Room", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "How it works" })).toBeVisible();
  await expect(page.locator(".steps li")).toHaveCount(3);
  await expect(page.getByText("prepare_anchor")).toBeVisible();
  await page.getByRole("link", { name: "See an example brief" }).click();
  await expect(page).toHaveURL(new RegExp(`/r/${MINT}`));
  await page.goto("/");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
