import { notFound, redirect } from "next/navigation";
import { BackButton } from "@/components/ui/back-button";
import { createClient } from "@/lib/supabase/server";
import { FulfillmentForm } from "./fulfillment-form";
import type { PickupSpot } from "@/lib/shop-fulfillment";
import { parseSizeOptions } from "@/lib/shop-sizes";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ListingFulfillmentPage({ params }: { params: { id: string } }) {
  if (!UUID.test(params.id)) notFound();
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: item, error }, { data: spot }, { data: profile }] = await Promise.all([
    supabase
      .from("nexgigs_shop_items")
      .select("id, title, seller_id, listing_type, pickup_enabled, local_delivery_enabled, delivery_radius_miles, delivery_fee_cents, shipping_enabled, shipping_fee_cents, stock_quantity, size_options")
      .eq("id", params.id)
      .eq("seller_id", user.id)
      .maybeSingle(),
    // RLS: a seller reads only their own spot.
    supabase.from("nexgigs_seller_pickup_spots")
      .select("line1, line2, city, state, postal_code, instructions")
      .eq("seller_id", user.id)
      .maybeSingle(),
    supabase.from("nexgigs_profiles").select("city, state").eq("id", user.id).maybeSingle(),
  ]);

  if (error) throw new Error("Could not load this listing");
  if (!item || item.listing_type !== "product") notFound();

  return (
    <div className="mx-auto max-w-lg space-y-6 px-4 py-6">
      <BackButton fallbackHref={`/shop/${item.id}`} />
      <header>
        <p className="text-sm text-zinc-400">{item.title}</p>
        <h1 className="page-title mt-1">Pickup, delivery, sizes & stock</h1>
      </header>
      <FulfillmentForm
        itemId={item.id}
        initial={{
          pickupEnabled: item.pickup_enabled,
          localDeliveryEnabled: item.local_delivery_enabled,
          deliveryRadiusMiles: item.delivery_radius_miles,
          deliveryFeeCents: item.delivery_fee_cents,
          shippingEnabled: item.shipping_enabled,
          shippingFeeCents: item.shipping_fee_cents,
          stockQuantity: item.stock_quantity,
        }}
        initialSizes={parseSizeOptions(item.size_options)}
        spot={spot ? {
          // The database only stores valid US state codes for a pickup spot.
          line1: spot.line1, line2: spot.line2, city: spot.city, state: spot.state as PickupSpot["state"],
          postalCode: spot.postal_code, instructions: spot.instructions,
        } : null}
        sellerCity={profile?.city && profile?.state ? `${profile.city}, ${profile.state}` : null}
      />
    </div>
  );
}
