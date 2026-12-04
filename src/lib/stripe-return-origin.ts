/**
 * The origin that Stripe-hosted pages (shop checkout, subscription checkout,
 * seller onboarding) send people back to.
 *
 * SHOP_CHECKOUT_RETURN_ORIGIN pins it for one deployment, such as a Preview
 * whose protected URL differs from the one people browse. Otherwise people
 * return to the site the request came from, so Production keeps nexgigs.com.
 * A configured value that is not an http(s) URL is ignored.
 */
export function stripeReturnOrigin(
  requestUrl: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const configured = env.SHOP_CHECKOUT_RETURN_ORIGIN?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === "https:" || url.protocol === "http:") return url.origin;
    } catch {
      // Not a URL at all; handled by the warning below.
    }
    console.warn("SHOP_CHECKOUT_RETURN_ORIGIN is not an http(s) URL; using the request origin instead");
  }
  return new URL(requestUrl).origin;
}
