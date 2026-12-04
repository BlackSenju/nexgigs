import { expect, test, type Page } from "@playwright/test";

// What someone sees before they have an account. Runs against whatever data
// the site has, so each test accepts either real content or the honest empty
// state, and never depends on a particular listing existing.

/** No sideways scrolling: the page fits the screen it is on. */
async function expectNoSidewaysScroll(page: Page) {
  const overflows = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflows, "page scrolls sideways").toBe(false);
}

/** 12px is the smallest text anywhere. */
async function expectReadableText(page: Page) {
  const tooSmall = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("main *"))
      .filter((el) => el.children.length === 0 && (el.textContent ?? "").trim().length > 0)
      .filter((el) => el.offsetParent !== null && parseFloat(getComputedStyle(el).fontSize) < 12)
      .map((el) => `${el.tagName.toLowerCase()}: "${(el.textContent ?? "").trim().slice(0, 40)}"`)
      .slice(0, 5));
  expect(tooSmall, "text smaller than 12px").toEqual([]);
}

test.describe("home", () => {
  test("opens on a search box, with shop and gig sections below", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("search")).toBeVisible();
    await expect(page.getByRole("heading", { name: "New in the shop" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Latest gigs" })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectReadableText(page);
  });

  test("searching the shop from home lands on the shop with the search applied", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("search").getByRole("searchbox").fill("candle");
    await page.getByRole("search").getByRole("button", { name: "Search" }).click();
    await expect(page).toHaveURL(/\/shop\?.*q=candle/);
    await expect(page.getByRole("heading", { level: 1, name: "Shop local" })).toBeVisible();
    await expect(page.getByRole("searchbox")).toHaveValue("candle");
  });

  test("switching to Gigs sends the search to the gig feed", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("group", { name: "What to search" }).getByRole("button", { name: "Gigs" }).click();
    await page.getByRole("search").getByRole("searchbox").fill("lawn");
    await page.getByRole("search").getByRole("button", { name: "Search" }).click();
    await expect(page).toHaveURL(/\/jobs\?.*q=lawn/);
    await expect(page.getByRole("heading", { level: 1, name: "Browse gigs" })).toBeVisible();
  });

  test("each home section shows listings or says honestly that there are none", async ({ page }) => {
    await page.goto("/");
    const shop = page.locator("section", { has: page.getByRole("heading", { name: "New in the shop" }) });
    await expect(shop.locator("article").first().or(shop.getByText(/Be the first to sell in/))).toBeVisible();
    const gigs = page.locator("section", { has: page.getByRole("heading", { name: "Latest gigs" }) });
    await expect(gigs.locator("article").first().or(gigs.getByText(/Post the first gig in/))).toBeVisible();
  });
});

test.describe("shop", () => {
  test("filters live in the URL and a search with no matches says so", async ({ page }) => {
    await page.goto("/shop?type=service");
    await expect(page.getByRole("group", { name: "Listing type" }).getByRole("button", { name: "Services" }))
      .toHaveAttribute("aria-pressed", "true");

    await page.goto("/shop?q=zzzz-no-such-thing-zzzz");
    await expect(page.getByRole("heading", { name: "No matching listings" })).toBeVisible();
    await page.getByRole("button", { name: "Clear search and filters" }).click();
    await expect(page).toHaveURL(/\/shop$/);
    await expectNoSidewaysScroll(page);
  });

  test("a listing shows its price and asks a guest to sign in before buying", async ({ page }) => {
    await page.goto("/shop");
    const firstListing = page.locator("article h2 a").first();
    const empty = page.getByText(/Be the first to sell in/);
    await expect(firstListing.or(empty)).toBeVisible();
    test.skip(await empty.isVisible(), "this site has no listings yet");

    await firstListing.click();
    await expect(page).toHaveURL(/\/shop\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText(/^\$\d/).first()).toBeVisible();
    // Either it can be bought (and a guest is asked to sign in) or the page says why not.
    const signIn = page.getByRole("link", { name: /Sign in to (buy|book)/ });
    const notSold = page.getByText(/Sold out|Not sold through checkout yet/);
    await expect(signIn.or(notSold).first()).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectReadableText(page);
  });
});

test.describe("gigs", () => {
  test("the gig feed never sends a gig's exact coordinates to the browser", async ({ page }) => {
    const bodies: string[] = [];
    page.on("response", async (response) => {
      if (response.request().method() === "POST" && new URL(response.url()).pathname === "/jobs") {
        bodies.push(await response.text().catch(() => ""));
      }
    });
    await page.goto("/jobs");
    await expect(page.locator("article").first().or(page.getByText(/Post the first gig in/))).toBeVisible();

    const payload = bodies.join("\n");
    // Areas are grid centres: three decimals at most (42.885). Stored
    // coordinates have five or more.
    expect(payload).not.toMatch(/"(latitude|longitude)":-?\d+\.\d{4,}/);
    expect(payload).not.toMatch(/"(address|zip_code)"/);
    await expectNoSidewaysScroll(page);
  });

  test("a category link from home filters the feed", async ({ page }) => {
    await page.goto(`/jobs?category=${encodeURIComponent("Home & Yard")}`);
    await expect(page.getByRole("group", { name: "Category" }).getByRole("button", { name: "Home & Yard" }))
      .toHaveAttribute("aria-pressed", "true");
  });
});

test.describe("guard rails", () => {
  test("checkout refuses a guest with a plain message and a code", async ({ request }) => {
    const response = await request.post("/api/stripe/shop-checkout", {
      data: { itemId: "00000000-0000-4000-8000-000000000000" },
    });
    expect(response.status()).toBe(401);
    const body = await response.json();
    expect(body.code).toBe("not_authenticated");
    expect(typeof body.error).toBe("string");
  });

  test("an unknown page offers a way back", async ({ page }) => {
    const response = await page.goto("/this-page-does-not-exist");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "We can't find that page" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Go to home" })).toBeVisible();
  });

  test("the internal style guide loads off the live site", async ({ page }) => {
    await page.goto("/styleguide");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("One accent");
  });
});
