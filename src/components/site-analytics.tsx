"use client";

import { Analytics } from "@vercel/analytics/react";
import { analyticsUrl } from "@/lib/analytics-url";

/** Vercel's visit counts, without private codes from page addresses. */
export function SiteAnalytics() {
  return <Analytics beforeSend={(event) => ({ ...event, url: analyticsUrl(event.url) })} />;
}
