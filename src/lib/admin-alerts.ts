/**
 * Admin alerts (Discord channels and admin emails) can be switched off per
 * environment with ADMIN_ALERTS=off. Vercel Preview sets it so staging test
 * traffic never posts to the real NexGigs channels or inbox; Production leaves
 * it unset, so alerts stay on there.
 */
export function adminAlertsMuted(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.ADMIN_ALERTS?.trim().toLowerCase() === "off";
}
