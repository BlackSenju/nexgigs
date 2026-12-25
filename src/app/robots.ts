import type { MetadataRoute } from "next";
import { PROTECTED_PREFIXES } from "@/lib/route-access";
import { LIVE_SITE_URL } from "@/lib/site-url";

// robots.txt matches the start of an address, so a bare "/shop/sell" would also
// block the public "/shop/seller/…". `$` ends the match; the slash covers what's below.
const accountPages = PROTECTED_PREFIXES.flatMap((prefix) => [`${prefix}$`, `${prefix}/`]);

/** Public pages are open to search engines; pages that need an account only lead to sign-in. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/auth/", ...accountPages] },
    sitemap: `${LIVE_SITE_URL}/sitemap.xml`,
  };
}
