import type { MetadataRoute } from "next";
import { PROTECTED_PREFIXES } from "@/lib/route-access";
import { LIVE_SITE_URL } from "@/lib/site-url";

/** Public pages are open to search engines; pages that need an account only lead to sign-in. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/auth/", ...PROTECTED_PREFIXES] },
    sitemap: `${LIVE_SITE_URL}/sitemap.xml`,
  };
}
