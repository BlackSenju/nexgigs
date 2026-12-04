import { expect, test, type Page } from "@playwright/test";

// The money path, end to end: sign up, list something, buy it, see the payout.
//
// These create real rows and a real Stripe TEST payment, so they only run
// when asked for and only against a test environment:
//
//   E2E_JOURNEYS=1               opt in
//   E2E_BASE_URL                 a Vercel preview or http://localhost:3000 (never the live site)
//   E2E_SELLER_EMAIL / _PASSWORD a staging account whose Stripe sandbox payouts are set up
//   E2E_BUYER_EMAIL / _PASSWORD  a second staging account
//   E2E_SIGNUP_EMAIL             optional: an inbox you control, for the sign-up test.
//                                A "+tag" is added so every run uses a new address.
//
// Passwords come from the environment and are never written to this file.
// The card is Stripe's published test card; the checkout route itself refuses
// to run with a live Stripe key.

const env = process.env;
const enabled = env.E2E_JOURNEYS === "1";
const seller = { email: env.E2E_SELLER_EMAIL ?? "", password: env.E2E_SELLER_PASSWORD ?? "" };
const buyer = { email: env.E2E_BUYER_EMAIL ?? "", password: env.E2E_BUYER_PASSWORD ?? "" };

const STRIPE_TEST_CARD = "4242 4242 4242 4242";
const LISTING_PRICE = "12.00";
// 10% of $12.00 with the default fee setting; the order page shows the real figure.
const runId = Date.now().toString(36);
const listingTitle = `E2E test listing ${runId}`;

test.describe.configure({ mode: "serial" });
test.skip(!enabled, "Set E2E_JOURNEYS=1 with the test accounts to run the sign up, list, buy and payout journeys.");

async function signIn(page: Page, account: { email: string; password: string }) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password").fill(account.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

async function signOut(page: Page) {
  await page.context().clearCookies();
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Sign in" }).first()).toBeVisible();
}

let listingUrl = "";
let orderUrl = "";

test("sign up: a new person can create an account", async ({ page }) => {
  test.skip(!env.E2E_SIGNUP_EMAIL, "Set E2E_SIGNUP_EMAIL to an inbox you control to run the sign-up test.");
  const [name, domain] = String(env.E2E_SIGNUP_EMAIL).split("@");
  const email = `${name}+e2e-${runId}@${domain}`;

  await page.goto("/signup");
  await page.getByLabel("First name").fill("Test");
  await page.getByLabel("Last initial").fill("E");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(`E2e-${runId}-${Math.random().toString(36).slice(2, 10)}!`);
  await page.getByLabel("City").fill("Milwaukee");
  // State is a searchable dropdown, not a native select.
  await page.getByLabel("State").click();
  await page.getByLabel("Search states").fill("Wisconsin");
  await page.getByRole("button", { name: /^WI\s*Wisconsin$/ }).click();
  await page.getByLabel("ZIP code").fill("53202");
  await page.getByRole("button", { name: /Create account|Sign up|Join/ }).click();

  // Depending on the project's email settings the person is either signed in
  // or asked to confirm their email. Both are a successful sign-up.
  await expect(page.getByText(/check your (email|inbox)|confirm your email/i).or(page.getByRole("heading", { name: /Welcome|Your overview/ })))
    .toBeVisible({ timeout: 30_000 });
});

test("list: a seller with payouts set up can publish a listing and sees what they get", async ({ page }) => {
  test.skip(!seller.email || !seller.password, "Set E2E_SELLER_EMAIL and E2E_SELLER_PASSWORD.");
  await signIn(page, seller);

  await page.goto("/shop/sell");
  await page.getByRole("button", { name: /Digital Product/ }).click();

  // Category is a searchable dropdown too; its label opens it.
  await page.getByLabel("Category").click();
  await page.getByRole("button", { name: "Business & Professional" }).click();
  await page.getByLabel("Title").fill(listingTitle);
  await page.locator("textarea").first().fill("Created by the end-to-end test. Safe to delete.");
  await page.getByRole("button", { name: /Continue to Pricing/ }).click();

  await page.getByLabel("Price").fill(LISTING_PRICE);
  // Fees are shown before publishing, from the same setting checkout uses.
  const breakdown = page.locator("dl", { hasText: "You get" });
  await expect(breakdown).toContainText("NexGigs fee");
  await expect(breakdown).toContainText(/You get\s*\$\d+\.\d{2}/);

  await page.getByRole("button", { name: /^List for \$/ }).click();
  await expect(page.getByText("Your listing is now live in the NexGigs Shop.")).toBeVisible({ timeout: 30_000 });

  // Find it the way a buyer would: search the shop for its title.
  await page.goto(`/shop?q=${encodeURIComponent(listingTitle)}`);
  await page.getByRole("link", { name: listingTitle }).click();
  await expect(page).toHaveURL(/\/shop\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: listingTitle })).toBeVisible();
  // The owner sees their own breakdown, not a buy button.
  await expect(page.getByText("This is your listing")).toBeVisible();
  await expect(page.getByRole("button", { name: /Buy now|Book now/ })).toHaveCount(0);
  listingUrl = page.url();
});

test("buy: a buyer pays with Stripe's test card and lands on a paid order", async ({ page }) => {
  test.skip(!listingUrl, "The listing step did not run.");
  test.skip(!buyer.email || !buyer.password, "Set E2E_BUYER_EMAIL and E2E_BUYER_PASSWORD.");
  test.setTimeout(180_000);
  await signIn(page, buyer);

  await page.goto(listingUrl);
  // The total shown is the total charged.
  await expect(page.getByText(`$${LISTING_PRICE}`).first()).toBeVisible();
  await page.getByRole("button", { name: "Buy now" }).click();

  // Stripe's hosted checkout, in test mode.
  await page.waitForURL(/checkout\.stripe\.com/, { timeout: 60_000 });
  await page.getByLabel(/Card number/i).fill(STRIPE_TEST_CARD);
  await page.getByLabel(/Expiration/i).fill("12 / 34");
  await page.getByLabel(/CVC/i).fill("123");
  await page.getByLabel(/Cardholder name|Name on card/i).fill("E2E Buyer");
  const zip = page.getByLabel(/ZIP|Postal code/i);
  if (await zip.isVisible().catch(() => false)) await zip.fill("53202");
  await page.getByTestId("hosted-payment-submit-button").click();

  // Back on NexGigs, on the order. Payment is confirmed by Stripe's webhook,
  // so the page may say it is still confirming for a few seconds.
  await page.waitForURL(/\/orders\/[0-9a-f-]{36}/, { timeout: 90_000 });
  await expect(page.getByRole("status").getByText("Paid", { exact: true })).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText("Total you paid")).toBeVisible();
  // The buyer is never shown the seller's fee.
  await expect(page.getByText("NexGigs fee")).toHaveCount(0);
  orderUrl = page.url().split("?")[0];
});

test("payout: the seller sees the order, the fee and what they get", async ({ page }) => {
  test.skip(!orderUrl, "The buy step did not run.");
  await signOut(page);
  await signIn(page, seller);

  await page.goto(orderUrl);
  await expect(page.getByText("Order from your shop")).toBeVisible();
  await expect(page.getByRole("status").getByText("Paid", { exact: true })).toBeVisible();

  const amount = async (label: string) => {
    const row = page.locator("dl div", { hasText: label }).last();
    const text = (await row.locator("dd").textContent()) ?? "";
    return Math.round(Number(text.replace(/[^0-9.]/g, "")) * 100);
  };
  const paid = await amount("Buyer paid");
  const fee = await amount("NexGigs fee");
  const payout = await amount("You get, paid out by Stripe");
  expect(paid).toBe(1200);
  expect(fee).toBeGreaterThanOrEqual(0);
  expect(payout).toBe(paid - fee);
});

test.afterAll(async ({ browser }) => {
  // Take the test listing back out of the shop.
  if (!listingUrl || !seller.email) return;
  const page = await browser.newPage();
  try {
    await signIn(page, seller);
    await page.goto(listingUrl);
    await page.getByRole("button", { name: "Delete listing" }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete listing" }).click();
    await page.waitForURL(/\/profile\/me/, { timeout: 30_000 });
  } finally {
    await page.close();
  }
});
