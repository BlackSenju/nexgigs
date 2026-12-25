"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ListingCard, ListingGrid, type ListingCardData } from "@/components/shop/listing-card";
import { ShopReviews } from "@/components/shop/shop-reviews";
import { Avatar } from "@/components/ui/avatar";
import { BackButton } from "@/components/ui/back-button";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { DistanceBand } from "@/components/ui/distance-band";
import { BusinessBadge } from "@/components/ui/business-badge";
import { FounderBadge } from "@/components/ui/founder-badge";
import { LevelBadge } from "@/components/ui/level-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { PageContainer, PageHeader } from "@/components/ui/page-header";
import { ListingGridSkeleton, Skeleton, SkeletonGroup } from "@/components/ui/skeleton";
import { LISTING_TYPE_LABELS, catalogPriceSuffix, tidyPlace } from "@/lib/shop-card";
import { Check, MessageSquare, Share2, ShoppingBag } from "lucide-react";

type SellerProfile = {
  id: string;
  first_name: string;
  last_initial: string;
  avatar_url: string | null;
  city: string;
  state: string;
  bio: string | null;
  /** Set while the seller has closed their shop (Settings → Account and data). */
  shop_closed_at: string | null;
};

type ShopItem = {
  id: string;
  title: string;
  price: number;
  image_url: string | null;
  listing_type: string;
  recurring_interval: string | null;
  category: string;
  total_sold: number;
  created_at: string;
};

function toSellerCard(item: ShopItem): ListingCardData {
  return {
    id: item.id,
    title: item.title,
    price: Number(item.price),
    priceSuffix: catalogPriceSuffix(item.listing_type, item.recurring_interval),
    imageUrl: item.image_url,
    typeLabel: LISTING_TYPE_LABELS[item.listing_type] ?? null,
    soldCount: item.total_sold,
  };
}

function SellerSkeleton() {
  return (
    <PageContainer>
      <SkeletonGroup label="Loading seller" className="mb-8 flex items-center gap-4">
        <Skeleton className="h-20 w-20 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-32" />
        </div>
      </SkeletonGroup>
      <ListingGridSkeleton />
    </PageContainer>
  );
}

export default function SellerShopPage() {
  const params = useParams();
  const sellerId = params.id as string;

  const [seller, setSeller] = useState<SellerProfile | null>(null);
  const [items, setItems] = useState<ShopItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [itemsFailed, setItemsFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shareFailed, setShareFailed] = useState(false);

  useEffect(() => {
    async function load() {
      try {
        const supabase = createClient();

        const [profileRes, itemsRes, hiddenRes] = await Promise.all([
          supabase
            .from("nexgigs_profiles")
            .select("id, first_name, last_initial, avatar_url, city, state, bio, shop_closed_at")
            .eq("id", sellerId)
            .single(),
          supabase
            .from("nexgigs_shop_items")
            .select("id, title, price, image_url, listing_type, recurring_interval, category, total_sold, created_at")
            .eq("seller_id", sellerId)
            .eq("is_active", true)
            .order("created_at", { ascending: false }),
          // Suspended, or waiting out the 30 days after asking to delete their account.
          supabase.rpc("nexgigs_is_suspended", { p_user_id: sellerId }),
        ]);
        // Fail closed: an error or empty answer hides the shop too.
        if (hiddenRes.data !== false) {
          setSeller(null);
          return;
        }

        // PGRST116 is "no such row": a seller who doesn't exist, not a failure.
        if (profileRes.error && profileRes.error.code !== "PGRST116") {
          console.error("Seller profile failed to load", profileRes.error);
          setLoadFailed(true);
        }
        if (itemsRes.error) console.error("Seller listings failed to load", itemsRes.error);
        setSeller(profileRes.data as SellerProfile | null);
        setItems((itemsRes.data as ShopItem[]) ?? []);
        setItemsFailed(Boolean(itemsRes.error));
      } catch (error) {
        console.error("Seller page failed to load", error);
        setLoadFailed(true);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [sellerId]);

  async function handleShare() {
    const url = `${window.location.origin}/shop/seller/${sellerId}`;
    try {
      await navigator.clipboard.writeText(url);
      setShareFailed(false);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setShareFailed(true);
    }
  }

  // Collect unique categories from items
  const categories = Array.from(new Set(items.map((item) => item.category).filter(Boolean)));

  if (loading) return <SellerSkeleton />;

  if (!seller) {
    return (
      <PageContainer width="narrow">
        <BackButton fallbackHref="/shop" />
        {loadFailed ? (
          <PageHeader
            title="We couldn't load this seller"
            description="Check your connection and refresh the page."
          />
        ) : (
          <PageHeader
            title="Seller not found"
            description="This seller's page isn't available. Check the link, or browse the shop for other sellers."
          />
        )}
        <ButtonLink href="/shop">Browse the shop</ButtonLink>
      </PageContainer>
    );
  }

  const place = [tidyPlace(seller.city), seller.state?.trim().toUpperCase()].filter(Boolean).join(", ");

  return (
    <PageContainer>
      <BackButton fallbackHref="/shop" />

      <header className="mb-8 flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <Avatar
            src={seller.avatar_url}
            firstName={seller.first_name}
            lastInitial={seller.last_initial}
            size="xl"
          />
          <div className="min-w-0">
            <h1 className="page-title">
              {seller.first_name} {seller.last_initial}.
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-fg-muted">
              <BusinessBadge userId={sellerId} />
              <FounderBadge userId={sellerId} size="md" />
              <LevelBadge userId={sellerId} size="md" />
              <DistanceBand miles={null} place={place} className="text-sm" />
              {!itemsFailed && (
                <span>{items.length} {items.length === 1 ? "listing" : "listings"}</span>
              )}
            </div>
            {seller.bio && (
              <p className="mt-3 max-w-2xl whitespace-pre-wrap text-sm leading-6 text-fg-muted">{seller.bio}</p>
            )}
            {categories.length > 0 && (
              <ul aria-label="Categories" className="mt-3 flex flex-wrap gap-2">
                {categories.map((cat) => (
                  <li key={cat}><Badge>{cat}</Badge></li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="flex shrink-0 gap-2">
          <ButtonLink href={`/messages?to=${seller.id}`} variant="outline" className="flex-1 sm:flex-none">
            <MessageSquare aria-hidden="true" className="h-4 w-4" /> Message seller
          </ButtonLink>
          <Button variant="outline" onClick={handleShare}>
            {copied
              ? <><Check aria-hidden="true" className="h-4 w-4" /> Link copied</>
              : <><Share2 aria-hidden="true" className="h-4 w-4" /> Share</>}
          </Button>
        </div>
      </header>

      <div aria-live="polite">
        {shareFailed && (
          <Notice tone="warning" className="mb-6">
            We couldn&apos;t copy the link. Copy it from your browser&apos;s address bar instead.
          </Notice>
        )}
      </div>

      <section aria-labelledby="seller-listings">
        <h2 id="seller-listings" className="section-title mb-4">Listings</h2>
        {seller.shop_closed_at && (
          <Notice tone="info" className="mb-4">
            <strong>This shop is closed for now.</strong> {seller.first_name} isn&apos;t taking orders at the moment. Check back later.
          </Notice>
        )}
        {itemsFailed ? (
          <Notice tone="warning">We couldn&apos;t load this seller&apos;s listings. Refresh the page to try again.</Notice>
        ) : items.length > 0 ? (
          <ListingGrid>
            {items.map((item) => (
              <ListingCard key={item.id} listing={toSellerCard(item)} headingLevel="h3" />
            ))}
          </ListingGrid>
        ) : seller.shop_closed_at ? null : (
          <EmptyState
            icon={ShoppingBag}
            headingLevel="h3"
            title="Nothing listed right now"
            description={`${seller.first_name} has no active listings at the moment. Check back later, or see what other sellers have.`}
            action={<ButtonLink href="/shop">Browse the shop</ButtonLink>}
          />
        )}
      </section>

      <ShopReviews sellerId={seller.id} className="mt-10" />
    </PageContainer>
  );
}
