"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { SafetyActions } from "@/components/safety/safety-actions";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Bookmark, MessageSquare, Settings2, Share2, ShoppingBag, Trash2 } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { BusinessBadge } from "@/components/ui/business-badge";
import { LevelBadge } from "@/components/ui/level-badge";
import { BackButton } from "@/components/ui/back-button";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { FeeBreakdown } from "@/components/ui/fee-breakdown";
import { Notice } from "@/components/ui/notice";
import { Price } from "@/components/ui/price";
import { Rating } from "@/components/ui/rating";
import { ShopReviews } from "@/components/shop/shop-reviews";
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton";
import { StickyActionBar } from "@/components/ui/sticky-action-bar";
import { deleteShopListing, getShopFeeBps } from "@/lib/actions/shop";
import { isFavoriteItem, toggleFavoriteItem } from "@/lib/actions/social";
import { METHOD_LABELS, addressSchema, maxQuantity, offeredMethods } from "@/lib/shop-fulfillment";
import { billingOptions, planMessageHref, type BillingChoice } from "@/lib/plan-prices";
import { signInPath } from "@/lib/route-access";
import { catalogPriceSuffix, tidyPlace } from "@/lib/shop-card";
import { formatCents } from "@/lib/shop-order-status";
import { MAX_PRODUCT_QUANTITY, dollarsToCents } from "@/lib/shop-quote";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { EMPTY_ADDRESS, FulfillmentPicker, type ProductChoice } from "./fulfillment-picker";
import { Gallery } from "./gallery";

type Tier = "basic" | "standard" | "premium";

type ShopItem = {
  id: string;
  title: string;
  description: string;
  price: number;
  /** Missing until the weekly price column is on the database. */
  price_weekly?: number | null;
  price_basic: number | null;
  price_standard: number | null;
  price_premium: number | null;
  basic_description: string | null;
  standard_description: string | null;
  premium_description: string | null;
  listing_type: string;
  category: string;
  condition: string | null;
  pickup_enabled: boolean | null;
  local_delivery_enabled: boolean | null;
  delivery_radius_miles: number | null;
  delivery_fee_cents: number | null;
  shipping_enabled: boolean | null;
  shipping_fee_cents: number | null;
  stock_quantity: number | null;
  session_duration_minutes: number | null;
  session_format: string | null;
  group_max_size: number | null;
  recurring_interval: string | null;
  refund_policy: string | null;
  image_url: string | null;
  image_urls: string[] | null;
  total_sold: number;
  seller_id: string;
  seller: {
    id: string;
    first_name: string;
    last_initial: string;
    avatar_url: string | null;
    city: string;
    state: string;
  } | null;
};

type SellerRating = { average: number; count: number } | null;

const TYPE_LABELS: Record<string, string> = {
  digital: "Digital product",
  product: "Product",
  service: "Service",
  experience: "Experience",
  subscription: "Subscription",
};

const REFUND_LABELS: Record<string, string> = {
  no_refunds: "No refunds",
  "24_hours": "Refunds within 24 hours",
  "7_days": "Refunds within 7 days",
  "30_days": "Refunds within 30 days",
};

const TIERS: { key: Tier; label: string }[] = [
  { key: "basic", label: "Basic" },
  { key: "standard", label: "Standard" },
  { key: "premium", label: "Premium" },
];

const words = (value: string) => value.replace(/_/g, " ");

function ListingSkeleton() {
  return (
    <SkeletonGroup label="Loading listing" className="mx-auto grid max-w-page gap-8 px-4 py-6 sm:px-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <Skeleton className="aspect-[4/3] rounded-card" />
      <div className="space-y-4">
        <Skeleton className="h-5 w-24 rounded-full" />
        <Skeleton className="h-8 w-4/5" />
        <Skeleton className="h-9 w-28" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-20 w-full" />
      </div>
    </SkeletonGroup>
  );
}

function ShopItemPageInner() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const itemId = params.id as string;
  const checkoutReturned = searchParams.get("checkout_returned") === "true";

  const [item, setItem] = useState<ShopItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [sellerRating, setSellerRating] = useState<SellerRating>(null);
  const [selectedTier, setSelectedTier] = useState<Tier | null>(null);
  const [billing, setBilling] = useState<BillingChoice>("monthly");
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [pickupSpotSaved, setPickupSpotSaved] = useState(true);
  const [feeBps, setFeeBps] = useState<number | null>(null);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [buying, setBuying] = useState(false);
  const [buyError, setBuyError] = useState<string | null>(null);
  const [productChoice, setProductChoice] = useState<ProductChoice>({ method: null, quantity: 1, address: EMPTY_ADDRESS });
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // One ID per checkout attempt, so a double click or a retried request
  // reopens the same order. Any changed choice or a server error starts afresh.
  const checkoutRequest = useRef<{ key: string; id: string } | null>(null);

  // Coming back from Stripe with the browser's back button restores this page
  // from cache with the button still busy; make it usable again.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) setBuying(false); };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadFailed(false);
    setSaveError(null);
    async function load() {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();

      const [{ data, error }, favorited] = await Promise.all([
        supabase.from("nexgigs_shop_items").select(`
          *,
          seller:nexgigs_profiles!seller_id(id, first_name, last_initial, avatar_url, city, state)
        `).eq("id", itemId).eq("is_active", true).maybeSingle(),
        user ? isFavoriteItem(itemId).catch(() => false) : false,
      ]);

      // Pickup can only be bought once the seller has saved a spot. If the
      // check fails, offer it: checkout refuses it with a clear message.
      let spotSaved = true;
      if (data?.listing_type === "product" && data.pickup_enabled && data.seller_id) {
        const { data: has, error: spotError } = await supabase.rpc("nexgigs_seller_has_pickup_spot", { p_seller_id: data.seller_id });
        spotSaved = spotError ? true : Boolean(has);
      }

      // Low stock may include abandoned holds; release them before showing it.
      let loaded = data;
      if (data?.listing_type === "product" && typeof data.stock_quantity === "number"
          && data.stock_quantity < MAX_PRODUCT_QUANTITY) {
        const { data: stock, error: stockError } = await supabase.rpc("nexgigs_shop_release_stale_holds", { p_item_id: data.id });
        if (!stockError && typeof stock === "number") loaded = { ...data, stock_quantity: stock };
      }

      // Real reviews of the seller only; a seller with none shows no stars.
      let rating: SellerRating = null;
      if (data?.seller_id) {
        const { data: row } = await supabase.from("nexgigs_user_ratings")
          .select("average_rating, total_ratings").eq("user_id", data.seller_id).maybeSingle();
        const count = Number(row?.total_ratings ?? 0);
        if (count > 0) rating = { average: Number(row?.average_rating ?? 0), count };
      }

      // Only the owner sees what they get after the fee.
      const ownerFee = user && data?.seller_id === user.id ? await getShopFeeBps().catch(() => null) : null;

      if (cancelled) return;
      setCurrentUserId(user?.id ?? null);
      setPickupSpotSaved(spotSaved);
      setItem(loaded as ShopItem | null);
      setLoadFailed(Boolean(error));
      setSellerRating(rating);
      setFeeBps(ownerFee);
      setSaved(favorited);
      setLoading(false);
    }
    void load();
    return () => { cancelled = true; };
  }, [itemId]);

  async function handleSave() {
    setSaving(true);
    setSaveError(null);
    try {
      const result = await toggleFavoriteItem(itemId);
      if (result.error) setSaveError("Couldn't update your saved listings. Try again.");
      else setSaved(result.favorited);
    } catch {
      setSaveError("Couldn't update your saved listings. Try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleShare() {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: item?.title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShareNote("Link copied");
    } catch (error) {
      // Closing the share sheet isn't a failure.
      if (error instanceof DOMException && error.name === "AbortError") return;
      setShareNote("Couldn't copy the link. Copy it from the address bar instead.");
    }
    setTimeout(() => setShareNote(null), 4000);
  }

  async function handleDelete() {
    if (!item) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const result = await deleteShopListing(item.id);
      if (result.error) {
        setDeleteError("We couldn't delete this listing. Try again.");
        setDeleting(false);
        setConfirmingDelete(false);
        return;
      }
      router.push("/profile/me");
    } catch {
      setDeleteError("We couldn't delete this listing. Try again.");
      setDeleting(false);
      setConfirmingDelete(false);
    }
  }

  if (loading) return <ListingSkeleton />;

  if (!item) {
    return loadFailed ? (
      <EmptyState
        title="We couldn't load this listing"
        description="Check your connection and try again."
        action={<Button onClick={() => window.location.reload()}>Try again</Button>}
        className="py-24"
      />
    ) : (
      <EmptyState
        icon={ShoppingBag}
        title="This listing isn't available"
        description="It may have sold out or been taken down by the seller."
        action={<ButtonLink href="/shop">Browse the shop</ButtonLink>}
        className="py-24"
      />
    );
  }

  const isOwner = currentUserId === item.seller_id;
  const isProduct = item.listing_type === "product";
  const isBooking = item.listing_type === "service" || item.listing_type === "experience";
  const offers = offeredMethods(item, pickupSpotSaved);
  const quantityLimit = maxQuantity(item);
  const soldOut = isProduct && quantityLimit === 0;
  const billingChoices = billingOptions(item);
  // Checkout charges once, so a plan with a weekly or monthly choice is arranged with the seller.
  const checkoutSupported = billingChoices.length === 0
    && (["digital", "service", "experience"].includes(item.listing_type)
      || (isProduct && offers.length > 0 && !soldOut));
  // A single option needs no choosing.
  const chosenMethod = productChoice.method ?? (offers.length === 1 ? offers[0].method : null);
  const chosenOffer = offers.find((o) => o.method === chosenMethod) ?? null;
  const quantity = Math.min(productChoice.quantity, Math.max(1, quantityLimit));

  const tiers = TIERS.flatMap(({ key, label }) => {
    const price = item[`price_${key}`];
    return price ? [{ key, label, price, description: item[`${key}_description`] }] : [];
  });
  const chosenBilling = billingChoices.find((choice) => choice.interval === billing) ?? billingChoices[0];
  const displayPrice = tiers.find((tier) => tier.key === selectedTier)?.price ?? chosenBilling?.price ?? item.price;
  const repeats = item.listing_type === "subscription" || Boolean(item.recurring_interval);
  const unitCents = dollarsToCents(displayPrice);
  const feeCents = isProduct ? chosenOffer?.feeCents ?? 0 : 0;
  // The all-in amount before payment: items plus the chosen delivery charge.
  const totalCents = unitCents === null ? null : unitCents * (isProduct ? quantity : 1) + feeCents;
  const totalNote = !isProduct ? "Total"
    : chosenMethod === "shipping" ? "Total with shipping"
      : chosenMethod === "local_delivery" ? "Total with delivery"
        : quantity > 1 ? `Total for ${quantity}` : "Total";

  async function startCheckout() {
    if (!item) return;
    setBuyError(null);
    let product = {};
    if (isProduct) {
      if (!chosenMethod) {
        setBuyError("Choose pickup, delivery or shipping.");
        return;
      }
      const sendsToAddress = chosenMethod === "local_delivery" || chosenMethod === "shipping";
      const address = sendsToAddress ? addressSchema.safeParse(productChoice.address) : null;
      if (address && !address.success) {
        setBuyError("Enter a full US address, with a 5-digit ZIP code.");
        return;
      }
      product = { fulfillmentMethod: chosenMethod, quantity, address: address?.data ?? null };
    }
    setBuying(true);
    const attemptKey = JSON.stringify({ tier: selectedTier, ...product });
    if (checkoutRequest.current?.key !== attemptKey) {
      checkoutRequest.current = { key: attemptKey, id: crypto.randomUUID() };
    }
    try {
      const res = await fetch("/api/stripe/shop-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemId: item.id, tier: selectedTier, ...product,
          expectedTotalCents: totalCents, requestId: checkoutRequest.current.id,
        }),
      });
      const data = await res.json();
      // This attempt is done either way; a later click starts a new checkout.
      checkoutRequest.current = null;
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      setBuyError(typeof data.error === "string" ? data.error : "We couldn't start checkout. Try again.");
      setBuying(false);
    } catch {
      setBuyError("We couldn't start checkout. Check your connection and try again.");
      setBuying(false);
    }
  }

  const details: [string, string][] = [
    ["Category", item.category],
    ...(isProduct && item.condition ? [["Condition", words(item.condition)] as [string, string]] : []),
    ...(item.session_duration_minutes ? [["Length", `${item.session_duration_minutes} minutes`] as [string, string]] : []),
    ...(item.session_format ? [["Format", words(item.session_format)] as [string, string]] : []),
    ...(item.group_max_size ? [["Group size", `Up to ${item.group_max_size} people`] as [string, string]] : []),
    ...(isProduct && offers.length > 0 ? [["Get it by", offers.map((o) => METHOD_LABELS[o.method]).join(", ")] as [string, string]] : []),
    ...(isProduct && item.stock_quantity !== null
      ? [["Availability", item.stock_quantity === 0 ? "Sold out" : `${item.stock_quantity} available`] as [string, string]] : []),
    ...(item.refund_policy ? [["Refunds", REFUND_LABELS[item.refund_policy] ?? words(item.refund_policy)] as [string, string]] : []),
  ];

  return (
    // The bottom padding keeps the fixed buy bar from covering the page on phones.
    <div className={cn("mx-auto max-w-page px-4 py-4 sm:px-8 sm:py-8", !isOwner && checkoutSupported && "pb-28 sm:pb-8")}>
      <div className="mb-2 flex items-start justify-between gap-3">
        <BackButton fallbackHref="/shop" />
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleShare}>
            <Share2 aria-hidden="true" className="h-4 w-4" /> Share
          </Button>
          {currentUserId && !isOwner ? (
            <Button variant="outline" size="sm" aria-pressed={saved} onClick={handleSave} disabled={saving}>
              <Bookmark aria-hidden="true" className={cn("h-4 w-4", saved && "fill-current")} />
              {saved ? "Saved" : "Save"}
            </Button>
          ) : !currentUserId ? (
            <ButtonLink href={signInPath(`/shop/${item.id}`)} variant="outline" size="sm">
              <Bookmark aria-hidden="true" className="h-4 w-4" /> Sign in to save
            </ButtonLink>
          ) : null}
        </div>
      </div>
      <div aria-live="polite" className="space-y-2">
        {shareNote && <Notice className="mb-3">{shareNote}</Notice>}
        {saveError && <Notice tone="danger" className="mb-3">{saveError}</Notice>}
      </div>

      <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0">
          <Gallery
            title={item.title}
            images={[item.image_url, ...(item.image_urls ?? [])]}
            emptyLabel={TYPE_LABELS[item.listing_type] ?? "Listing"}
          />
        </div>

        {/* Summary and buying: second on phones, pinned alongside on desktop. */}
        <div className="space-y-5 lg:sticky lg:top-24 lg:row-span-2 lg:self-start">
          <div>
            <Badge>{TYPE_LABELS[item.listing_type] ?? item.listing_type}</Badge>
            <h1 className="mt-3 text-2xl font-bold leading-tight tracking-tight text-foreground sm:text-3xl">{item.title}</h1>
            <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <Price amount={displayPrice} size="xl" suffix={chosenBilling?.suffix ?? catalogPriceSuffix(item.listing_type, item.recurring_interval)} />
              {item.total_sold > 0 && <span className="text-sm text-fg-muted">{item.total_sold} sold</span>}
            </div>
          </div>

          {tiers.length > 0 && (
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-foreground">Choose a package</legend>
              <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-1">
                {tiers.map((tier) => {
                  const selected = selectedTier === tier.key;
                  return (
                    <button
                      key={tier.key}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setSelectedTier(selected ? null : tier.key)}
                      className={cn(
                        "rounded-control border p-3 text-left transition-colors",
                        selected ? "border-foreground bg-surface-raised" : "border-line-strong hover:border-fg-subtle",
                      )}
                    >
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="text-sm font-medium text-foreground">{tier.label}</span>
                        <Price amount={tier.price} />
                      </span>
                      {tier.description && <span className="mt-1 block text-xs leading-5 text-fg-muted">{tier.description}</span>}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          )}

          {billingChoices.length > 0 && (
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-foreground">Choose how you pay</legend>
              <div className="grid grid-cols-2 gap-2">
                {billingChoices.map((choice) => {
                  const selected = chosenBilling?.interval === choice.interval;
                  return (
                    <button
                      key={choice.interval}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setBilling(choice.interval)}
                      className={cn(
                        "rounded-control border p-3 text-left transition-colors",
                        selected ? "border-foreground bg-surface-raised" : "border-line-strong hover:border-fg-subtle",
                      )}
                    >
                      <span className="block text-sm font-medium text-foreground">{choice.label}</span>
                      <Price amount={choice.price} suffix={choice.suffix} />
                    </button>
                  );
                })}
              </div>
            </fieldset>
          )}

          {checkoutReturned && (
            <Notice>Check your Stripe receipt for payment confirmation.</Notice>
          )}

          {!isOwner ? (
            <>
              {checkoutSupported && isProduct && (
                <FulfillmentPicker
                  offers={offers}
                  maxQuantity={quantityLimit}
                  sellerCity={tidyPlace(item.seller?.city)}
                  choice={{ ...productChoice, method: chosenMethod, quantity }}
                  onChange={setProductChoice}
                />
              )}
              {buyError && <Notice tone="danger">{buyError}</Notice>}
              {checkoutSupported ? (
                <StickyActionBar
                  summary={totalCents !== null && (
                    <>
                      <p className="text-xs text-fg-muted">{totalNote}</p>
                      <p className="text-xl font-bold tabular-nums tracking-tight text-foreground">{formatCents(totalCents)}</p>
                    </>
                  )}
                >
                  {currentUserId ? (
                    <Button size="lg" loading={buying} onClick={startCheckout} className="min-w-36">
                      {buying ? "Starting checkout" : isBooking ? "Book now" : "Buy now"}
                    </Button>
                  ) : (
                    <ButtonLink href={signInPath(`/shop/${item.id}`)} size="lg" className="min-w-36">
                      Sign in to {isBooking ? "book" : "buy"}
                    </ButtonLink>
                  )}
                </StickyActionBar>
              ) : (
                <Notice tone={soldOut ? "warning" : "info"} title={soldOut ? "Sold out" : "Not sold through checkout yet"}>
                  {soldOut
                    ? "Message the seller to ask when more are coming."
                    : "Message the seller for availability and how to get it."}
                </Notice>
              )}
              {checkoutSupported && (
                <p className="text-xs leading-5 text-fg-subtle">
                  The total above is what you&apos;re charged; nothing is added later.
                </p>
              )}
              {item.seller && (
                <ButtonLink href={chosenBilling ? planMessageHref(item.seller.id, item.id, chosenBilling.interval) : `/messages?to=${item.seller.id}`} variant="outline" className="w-full">
                  <MessageSquare aria-hidden="true" className="h-4 w-4" /> {chosenBilling ? `Message seller about ${chosenBilling.interval} billing` : "Message seller"}
                </ButtonLink>
              )}
            </>
          ) : (
            <div className="space-y-3">
              <Notice title="This is your listing">Buyers see everything on this page except the amounts below.</Notice>
              <FeeBreakdown itemsCents={unitCents} feeBps={feeBps} />
              {deleteError && <Notice tone="danger">{deleteError}</Notice>}
              {isProduct && (
                <ButtonLink href={`/shop/${item.id}/fulfillment`} variant="outline" className="w-full">
                  <Settings2 aria-hidden="true" className="h-4 w-4" /> Pickup, delivery and stock
                </ButtonLink>
              )}
              {repeats && (
                <ButtonLink href={`/shop/${item.id}/pricing`} variant="outline" className="w-full">
                  <Settings2 aria-hidden="true" className="h-4 w-4" /> Price and billing
                </ButtonLink>
              )}
              <Button variant="ghost" className="w-full text-danger hover:text-danger" onClick={() => setConfirmingDelete(true)}>
                <Trash2 aria-hidden="true" className="h-4 w-4" /> Delete listing
              </Button>
              <ConfirmDialog
                open={confirmingDelete}
                title="Delete this listing?"
                description="It comes out of the shop straight away. Orders already placed are not affected."
                confirmLabel="Delete listing"
                confirmVariant="danger"
                busy={deleting}
                onConfirm={handleDelete}
                onCancel={() => setConfirmingDelete(false)}
              />
            </div>
          )}

          {item.seller && (
            <section aria-label="Seller" className="rounded-card border border-line bg-card p-4 shadow-card">
              <div className="flex items-center gap-3">
                <Avatar src={item.seller.avatar_url} firstName={item.seller.first_name} lastInitial={item.seller.last_initial} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-foreground">
                    <Link href={`/profile/${item.seller.id}`} className="rounded hover:underline">
                      {item.seller.first_name} {item.seller.last_initial}.
                    </Link>
                    <BusinessBadge userId={item.seller.id} />
                    <LevelBadge userId={item.seller.id} />
                    <Rating average={sellerRating?.average} count={sellerRating?.count} />
                  </p>
                  <p className="text-xs text-fg-muted">
                    {[tidyPlace(item.seller.city), item.seller.state?.toUpperCase()].filter(Boolean).join(", ") || "Location not set"}
                  </p>
                </div>
              </div>
              <Link href={`/shop/seller/${item.seller.id}`} className="mt-3 inline-block rounded text-sm font-medium text-fg-muted underline-offset-2 hover:text-foreground hover:underline">
                See everything {item.seller.first_name} sells
              </Link>
              {currentUserId && !isOwner && (
                <SafetyActions
                  target={{ type: "listing", id: item.id }}
                  member={{ id: item.seller.id, name: `${item.seller.first_name} ${item.seller.last_initial}.` }}
                  className="mt-3 -ml-2"
                />
              )}
            </section>
          )}
        </div>

        <div className="min-w-0 space-y-8">
          <section aria-labelledby="listing-about">
            <h2 id="listing-about" className="section-title">About this {isProduct ? "item" : "listing"}</h2>
            <p className="mt-3 whitespace-pre-wrap text-base leading-7 text-fg-muted">{item.description}</p>
          </section>

          <section aria-labelledby="listing-details">
            <h2 id="listing-details" className="section-title">Details</h2>
            <dl className="mt-3 divide-y divide-line rounded-card border border-line bg-card">
              {details.map(([label, value]) => (
                <div key={label} className="flex items-baseline justify-between gap-6 px-4 py-3 text-sm">
                  <dt className="text-fg-muted">{label}</dt>
                  <dd className="text-right font-medium text-foreground first-letter:uppercase">{value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <ShopReviews itemId={item.id} />

          {/* Platform note (main #32): said once, for buyers and sellers alike. */}
          {checkoutSupported && (
            <p className="text-center text-xs text-fg-subtle">
              Payments are processed by Stripe&apos;s secure checkout.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ShopItemPage() {
  return (
    <Suspense fallback={<ListingSkeleton />}>
      <ShopItemPageInner />
    </Suspense>
  );
}
