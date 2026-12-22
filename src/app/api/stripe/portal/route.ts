import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { apiError, notAuthenticated, rateLimited } from "@/lib/api-response";
import { billingPortalUrl } from "@/lib/billing-portal";
import { isLate, isStripePlanId, type PlanRow } from "@/lib/plan-billing";
import { planCustomer, readPlanRow } from "@/lib/plan-store";
import { withinLimits } from "@/lib/request-limits";
import { safeError } from "@/lib/safe-error";
import { keepPayingCard } from "@/lib/stripe-plans";
import { stripeReturnOrigin } from "@/lib/stripe-return-origin";

/** Someone here to fix a late payment keeps the card they fix it with. If that can't be set, they can still pay. */
async function rememberFixedCard(row: PlanRow | null): Promise<void> {
  if (!row?.stripe_status || !isLate(row.stripe_status) || !isStripePlanId(row.stripe_subscription_id)) return;
  try {
    await keepPayingCard(row.stripe_subscription_id);
  } catch (error) {
    safeError("stripe.portal.keepPayingCard", error, "");
  }
}

/**
 * POST /api/stripe/portal
 *
 * A link to Stripe's billing page for the signed-in member: their card,
 * receipts and plan. Cancelling has its own button (cancelMyPlan), because
 * this page asks someone behind on payment to pay first.
 */
export async function POST(request: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return notAuthenticated();
  if (!(await withinLimits([["billingPortalPerUser", user.id]]))) return rateLimited(10 * 60);

  try {
    const [{ data: profile, error }, row] = await Promise.all([
      supabase.rpc("nexgigs_my_profile").maybeSingle(),
      readPlanRow(createAdminClient(), user.id),
    ]);
    if (error) throw error;
    const customerId = await planCustomer(row, profile?.stripe_customer_id);
    if (!customerId) return apiError("not_found", "You don't have a paid plan to manage.");

    await rememberFixedCard(row);
    const returnUrl = `${stripeReturnOrigin(request.url)}/subscription?billing=done`;
    return NextResponse.json({ url: await billingPortalUrl(customerId, returnUrl) });
  } catch (error) {
    return apiError("server_error", safeError("stripe.portal", error, "We couldn't open your billing page. Please try again."));
  }
}
