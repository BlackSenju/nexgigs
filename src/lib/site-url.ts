/**
 * The site that links in emails (and other server-built links) should open.
 *
 * Production and local runs use the live site. A Vercel preview uses its
 * branch address (VERCEL_BRANCH_URL, which follows every push to the
 * branch), or failing that its own deployment address, so testers on staging
 * land on the staging site they signed up on instead of nexgigs.com.
 * Vercel sets these system variables; a value that isn't a bare host is
 * ignored.
 */
export const LIVE_SITE_URL = "https://nexgigs.com";

const BARE_HOST = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::\d{1,5})?$/i;

export function siteUrl(env: Record<string, string | undefined> = process.env): string {
  if (env.VERCEL_ENV !== "preview") return LIVE_SITE_URL;
  const host = [env.VERCEL_BRANCH_URL, env.VERCEL_URL]
    .map((value) => value?.trim())
    .find((value) => value && BARE_HOST.test(value));
  return host ? `https://${host}` : LIVE_SITE_URL;
}
