import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { asJson } from "@/lib/supabase/types";

type AuditAction =
  | "auth.signup"
  | "auth.login"
  | "auth.logout"
  | "auth.mfa_enabled"
  | "auth.mfa_disabled"
  | "auth.password_changed"
  | "auth.failed_login"
  | "profile.updated"
  | "profile.verified"
  | "profile.background_checked"
  | "job.created"
  | "job.updated"
  | "job.deleted"
  | "job.applied"
  | "job.hired"
  | "job.completed"
  | "job.cancelled"
  | "payment.authorized"
  | "payment.captured"
  | "payment.released"
  | "payment.refunded"
  | "payment.disputed"
  | "rating.submitted"
  | "ghost.reported"
  | "ghost.wall_added"
  | "message.sent"
  | "guild.created"
  | "guild.joined"
  | "shop.item_listed"
  | "shop.item_deleted"
  | "shop.fulfillment_updated"
  | "shop.plan_prices_updated"
  | "shop.pickup_spot_saved"
  | "shop.order_placed"
  | "shop.reward_redeemed"
  | "subscription.upgraded"
  | "subscription.cancelled"
  | "storefront.draft_created"
  | "storefront.published"
  | "storefront.unpublished"
  | "shop.order_fulfilled"
  | "shop.order_refund_requested"
  | "shop.order_cancelled"
  | "shop.order_reviewed"
  | "account.shop_closed"
  | "account.shop_reopened"
  | "account.deletion_requested"
  | "account.deletion_cancelled"
  | "account.erased"
  | "founder.plan_chosen"
  | "testimonial.submitted"
  | "testimonial.removed"
  | "admin.action";

/**
 * Records one event. Written with the service role, so events with nobody
 * signed in (failed sign-ins, provider webhooks) are kept too. This is a plain
 * server module, not a "use server" file: callers pass a user id they have
 * already checked, so a browser must never be able to call it.
 *
 * Never throws; a miss is logged on the server.
 */
export async function logAuditEvent(
  userId: string | null,
  action: AuditAction,
  resourceType?: string,
  resourceId?: string,
  metadata?: Record<string, unknown>
): Promise<void> {
  try {
    const { error } = await createAdminClient().from("nexgigs_audit_log").insert({
      user_id: userId,
      action,
      resource_type: resourceType,
      resource_id: resourceId,
      metadata: asJson(metadata ?? {}),
    });
    if (error) console.error("[Audit] Failed to log event:", action, error.code);
  } catch (error) {
    console.error("[Audit] Failed to log event:", error);
  }
}
