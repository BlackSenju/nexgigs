import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests. Two suites:
 *
 *   guest     Browsing without an account. Needs no credentials.
 *               npm run e2e
 *
 *   journeys  Sign up, list, buy, payout. Needs staging test accounts and
 *             Stripe in test mode; see e2e/journeys.spec.ts for the variables.
 *               npm run e2e:journeys
 *
 * E2E_BASE_URL picks the site (default: the local dev server). The suites
 * refuse to run against the live site.
 */
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/.test(baseURL);

if (/^https?:\/\/(www\.)?nexgigs\.com/i.test(baseURL)) {
  throw new Error("End-to-end tests create accounts, listings and test payments. They never run against nexgigs.com.");
}

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./e2e/.results",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "guest-desktop", testMatch: /guest\.spec\.ts/, use: { ...devices["Desktop Chrome"] } },
    { name: "guest-phone", testMatch: /guest\.spec\.ts/, use: { ...devices["Pixel 7"] } },
    { name: "journeys", testMatch: /journeys\.spec\.ts/, use: { ...devices["Desktop Chrome"] } },
  ],
  // Locally, start (or reuse) the dev server. A deployed preview is used as is.
  webServer: isLocal
    ? { command: "npm run dev", url: baseURL, reuseExistingServer: true, timeout: 120_000 }
    : undefined,
});
