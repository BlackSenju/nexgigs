import { notFound, redirect } from "next/navigation";
import { BackButton } from "@/components/ui/back-button";
import { PLAN_INTERVALS, hasPackages, type PlanInterval } from "@/lib/plan-prices";
import { signInPath } from "@/lib/route-access";
import { createClient } from "@/lib/supabase/server";
import { PricingForm } from "./pricing-form";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ListingPricingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(signInPath(`/shop/${id}/pricing`));

  const { data: item, error } = await supabase
    .from("nexgigs_shop_items")
    .select("id, title, price, price_weekly, recurring_interval, listing_type, price_basic, price_standard, price_premium")
    .eq("id", id)
    .eq("seller_id", user.id)
    .eq("is_active", true)
    .maybeSingle();

  if (error) throw new Error("Could not load this listing");
  if (!item || !(item.listing_type === "subscription" || item.recurring_interval)) notFound();

  // A plan with nothing on record is shown as monthly everywhere else.
  const interval: PlanInterval = PLAN_INTERVALS.find((value) => value === item.recurring_interval) ?? "monthly";

  return (
    <div className="mx-auto max-w-lg space-y-6 px-4 py-6">
      <BackButton fallbackHref={`/shop/${item.id}`} />
      <h1 className="page-title">Price and billing</h1>
      <PricingForm
        itemId={item.id}
        initial={{
          title: item.title,
          price: Number(item.price),
          interval,
          weeklyPrice: item.price_weekly === null ? null : Number(item.price_weekly),
        }}
        hasPackages={hasPackages(item)}
      />
    </div>
  );
}
