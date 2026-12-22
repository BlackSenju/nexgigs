"use server";

import { createClient } from "@/lib/supabase/server";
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

export async function logAuditEvent(
  userId: string | null,
  action: AuditAction,
  resourceType?: string,
  resourceId?: string,
  metadata?: Record<string, unknown>
): Promise<void> {
  try {
    const supabase = createClient();
    await supabase.from("nexgigs_audit_log").insert({
      user_id: userId,
      action,
      resource_type: resourceType,
      resource_id: resourceId,
      metadata: asJson(metadata ?? {}),
    });
  } catch (error) {
    console.error("[Audit] Failed to log event:", error);
  }
}
