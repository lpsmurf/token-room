import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

const root = fileURLToPath(new URL("../..", import.meta.url));
// Dedicated, gitignored store: committed reports in reports/ never affect the e2e run.
const reportsDir = fileURLToPath(new URL("./.e2e-reports", import.meta.url));

/**
 * End-to-end tests on recorded mock data. Setup writes one report for a mock token with the real
 * brief code; the built app then runs with every upstream answered by e2e/mocks.mjs.
 */
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/setup.ts",
  timeout: 30_000,
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:3404", trace: "off" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "pnpm exec next start -p 3404",
    url: "http://localhost:3404",
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      NODE_OPTIONS: `--import ${root}e2e/intercept.mjs`,
      E2E_MOCKS: fileURLToPath(new URL("./e2e/mocks.mjs", import.meta.url)),
      REPORTS_DIR: reportsDir,
      COINGECKO_API_KEY: "e2e-not-a-key",
      SOLANA_RPC_URL: "https://rpc.e2e.test",
    },
  },
});
