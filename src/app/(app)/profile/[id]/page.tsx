"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Bookmark, Image as ImageIcon, MessageSquare, ShoppingBag, Star } from "lucide-react";
import { ProfileBio } from "@/components/profile/profile-bio";
import { ProfileBadges, ProfileHeader } from "@/components/profile/profile-header";
import { ProfileProof } from "@/components/profile/profile-proof";
import { ProfileSkills, toProfileSkill } from "@/components/profile/profile-skills";
import { ProfileTabs, profileTabPanel } from "@/components/profile/profile-tabs";
import { ReviewList, toProfileReview } from "@/components/profile/review-list";
import { ShareProfileButton } from "@/components/profile/share-profile-button";
import { WorkGrid, toWorkItem } from "@/components/profile/work-grid";
import { SafetyActions } from "@/components/safety/safety-actions";
import { ListingCard, ListingGrid, type ListingCardData } from "@/components/shop/listing-card";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { PageContainer, PageHeader } from "@/components/ui/page-header";
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton";
import { firstTabWithContent, planLabel, type ProfileTab } from "@/lib/profile-view";
import { LISTING_TYPE_LABELS, catalogPriceSuffix, tidyPlace } from "@/lib/shop-card";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const TAB_IDS = "profile";
const TALENT_POOL_TIERS = ["business_growth", "enterprise"];
const COULD_NOT_LOAD = "We couldn't load this. Refresh the page to try again.";
const NOTHING_FAILED = { proof: false, work: false, shop: false, reviews: false };

type Row = Record<string, unknown>;

// Named columns, not `*`: a profile row also holds payment and contact fields.
const PUBLIC_PROFILE_COLUMNS =
  "id, first_name, last_initial, avatar_url, banner_url, bio, city, state, languages, identity_verified, background_checked, is_poster, is_gigger, created_at, shop_closed_at";

const SHOP_ITEM_COLUMNS = "id, title, price, image_url, listing_type, recurring_interval, total_sold, created_at";

/** One of this member's listings as the shared listing card shows it. */
function toListingCard(item: Row): ListingCardData {
  const type = typeof item.listing_type === "string" ? item.listing_type : null;
  return {
    id: String(item.id),
    title: String(item.title ?? ""),
    price: Number(item.price),
    priceSuffix: catalogPriceSuffix(type, item.recurring_interval as string | null | undefined),
    imageUrl: (item.image_url as string | null | undefined) ?? null,
    typeLabel: type ? LISTING_TYPE_LABELS[type] ?? null : null,
    soldCount: Number(item.total_sold ?? 0),
  };
}

function ProfileSkeleton() {
  return (
    <PageContainer width="narrow">
      <SkeletonGroup label="Loading profile" className="space-y-5">
        <div className="flex items-center gap-4">
          <Skeleton className="h-20 w-20 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-7 w-40" />
            <Skeleton className="h-4 w-32" />
          </div>
        </div>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-11 w-full" />
        <div className="grid grid-cols-3 gap-1 sm:gap-2">
          {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="aspect-square rounded-control" />)}
        </div>
      </SkeletonGroup>
    </PageContainer>
  );
}

export default function PublicProfilePage() {
  const id = String(useParams().id);
  const [profile, setProfile] = useState<Row | null>(null);
  const [skills, setSkills] = useState<Row[]>([]);
  const [portfolio, setPortfolio] = useState<Row[]>([]);
  const [shopItems, setShopItems] = useState<Row[]>([]);
  const [ratings, setRatings] = useState<Row[]>([]);
  const [userRating, setUserRating] = useState<Row | null>(null);
  const [gigsCompleted, setGigsCompleted] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  // Parts that failed to load say so; they never pass for "nothing here yet".
  const [failed, setFailed] = useState(NOTHING_FAILED);
  const [activeTab, setActiveTab] = useState<ProfileTab>("work");
  const [userTier, setUserTier] = useState("free");
  const [viewerTier, setViewerTier] = useState("free");
  const [isInPool, setIsInPool] = useState(false);
  const [poolLoading, setPoolLoading] = useState(false);
  const [poolFailed, setPoolFailed] = useState(false);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [isSelf, setIsSelf] = useState(false);
  const [unsharedUrl, setUnsharedUrl] = useState<string | null>(null);

  useEffect(() => {
    async function fetchProfile() {
      try {
        const supabase = createClient();

        const [profileRes, skillsRes, portfolioRes, ratingRes, activityRes, reviewsRes, shopRes, hiddenRes] = await Promise.all([
          supabase.from("nexgigs_profiles").select(PUBLIC_PROFILE_COLUMNS).eq("id", id).maybeSingle(),
          supabase.from("nexgigs_skills").select("*").eq("user_id", id),
          supabase.from("nexgigs_portfolio").select("*").eq("user_id", id).order("created_at", { ascending: false }),
          supabase.from("nexgigs_user_ratings").select("*").eq("user_id", id).maybeSingle(),
          supabase.from("nexgigs_user_xp").select("gigs_completed").eq("user_id", id).maybeSingle(),
          supabase.from("nexgigs_ratings").select(`
            *, rater:nexgigs_profiles!rater_id(first_name, last_initial)
          `).eq("ratee_id", id).order("created_at", { ascending: false }).limit(10),
          supabase.from("nexgigs_shop_items").select(SHOP_ITEM_COLUMNS).eq("seller_id", id).eq("is_active", true).order("created_at", { ascending: false }),
          // Suspended, or waiting out the 30 days after asking to delete their account.
          supabase.rpc("nexgigs_is_suspended", { p_user_id: id }),
        ]);

        const parts = { profile: profileRes, skills: skillsRes, portfolio: portfolioRes, rating: ratingRes, activity: activityRes, reviews: reviewsRes, listings: shopRes, "suspended check": hiddenRes };
        for (const [name, result] of Object.entries(parts)) {
          if (result.error) console.error(`Profile ${name} failed to load`, result.error);
        }

        // Fail closed: if the check errors or returns nothing, don't show the
        // profile. Signed-out visitors can run this check too.
        const hidden = hiddenRes.data;
        if (hidden !== false) {
          // A failed check still hides the profile, but says so honestly.
          if (hiddenRes.error) setLoadFailed(true);
          setProfile(null);
          return;
        }
        if (profileRes.error) {
          setLoadFailed(true);
          setProfile(null);
          return;
        }

        const member = profileRes.data as Row | null;
        const portfolioData = portfolioRes.data ?? [];
        const reviewsData = reviewsRes.data ?? [];
        // A closed shop keeps its listings off the profile, as on the shop page.
        const listings = member?.shop_closed_at ? [] : ((shopRes.data as Row[] | null) ?? []);
        setProfile(member);
        setSkills(skillsRes.data ?? []);
        setPortfolio(portfolioData);
        setShopItems(listings);
        setUserRating(ratingRes.data);
        setGigsCompleted(activityRes.data?.gigs_completed ?? 0);
        setRatings(reviewsData);
        setFailed({
          proof: Boolean(activityRes.error || ratingRes.error),
          work: Boolean(portfolioRes.error),
          shop: Boolean(shopRes.error),
          reviews: Boolean(reviewsRes.error),
        });
        setActiveTab(firstTabWithContent({
          work: portfolioData.length,
          shop: listings.length,
          reviews: reviewsData.length,
        }));

        const { data: sub } = await supabase
          .from("nexgigs_subscriptions")
          .select("tier")
          .eq("user_id", id)
          .eq("status", "active")
          .limit(1)
          .maybeSingle();
        if (sub?.tier) setUserTier(sub.tier);

        // The visitor's own plan and talent pool, when they are signed in.
        const { data: { user: viewer } } = await supabase.auth.getUser();
        if (viewer?.id === id) setIsSelf(true);
        if (viewer && viewer.id !== id) {
          setViewerId(viewer.id);
          const { data: viewerSub } = await supabase
            .from("nexgigs_subscriptions")
            .select("tier")
            .eq("user_id", viewer.id)
            .eq("status", "active")
            .limit(1)
            .maybeSingle();
          const vTier = viewerSub?.tier ?? "free";
          setViewerTier(vTier);

          if (TALENT_POOL_TIERS.includes(vTier)) {
            const { data: poolEntry } = await supabase
              .from("nexgigs_talent_pool")
              .select("id")
              .eq("business_user_id", viewer.id)
              .eq("gigger_id", id)
              .maybeSingle();
            setIsInPool(!!poolEntry);
          }
        }
      } catch (error) {
        console.error("Profile failed to load", error);
        setLoadFailed(true);
      } finally {
        setLoading(false);
      }
    }
    if (id) fetchProfile();
  }, [id]);

  if (loading) return <ProfileSkeleton />;

  if (!profile) {
    return (
      <PageContainer width="narrow">
        {loadFailed ? (
          <Notice tone="danger" title="We couldn't load this profile">
            Check your connection and refresh the page.
          </Notice>
        ) : (
          <>
            <PageHeader
              title="Profile not found"
              description="This profile isn't available. Check the link, or head back to see what's nearby."
            />
            <ButtonLink href="/">Go to home</ButtonLink>
          </>
        )}
      </PageContainer>
    );
  }

  async function handleTalentPoolToggle() {
    if (!viewerId || !id) return;
    setPoolLoading(true);
    setPoolFailed(false);
    const supabase = createClient();
    if (isInPool) {
      const { error } = await supabase
        .from("nexgigs_talent_pool")
        .delete()
        .eq("business_user_id", viewerId)
        .eq("gigger_id", id);
      if (!error) setIsInPool(false);
      else {
        console.error("Talent pool removal failed", error);
        setPoolFailed(true);
      }
    } else {
      const { error } = await supabase
        .from("nexgigs_talent_pool")
        .upsert(
          { business_user_id: viewerId, gigger_id: id, tags: [] },
          { onConflict: "business_user_id,gigger_id" }
        );
      if (!error) setIsInPool(true);
      else {
        console.error("Talent pool save failed", error);
        setPoolFailed(true);
      }
    }
    setPoolLoading(false);
  }

  const showTalentPoolBtn = viewerId && TALENT_POOL_TIERS.includes(viewerTier);

  const totalRatings = Number(userRating?.total_ratings ?? 0);
  const hireAgain = Number(userRating?.would_hire_again_percentage);

  const firstName = String(profile.first_name ?? "");
  const lastInitial = String(profile.last_initial ?? "");
  const name = `${firstName} ${lastInitial}.`;
  // The public city and state only; nothing narrower is shown on a profile.
  const place = [
    tidyPlace(profile.city as string | null),
    (profile.state as string | null)?.trim().toUpperCase(),
  ].filter(Boolean).join(", ");
  const languages = (profile.languages as string[] | null) ?? [];
  const work = portfolio.map(toWorkItem);
  const shopClosed = Boolean(profile.shop_closed_at);

  return (
    <PageContainer width="narrow" className="space-y-5">
      <ProfileHeader
        userId={id}
        firstName={firstName}
        lastInitial={lastInitial}
        avatarUrl={(profile.avatar_url as string | null) ?? null}
        bannerUrl={(profile.banner_url as string | null) ?? null}
        place={place}
      />

      <ProfileBadges
        identityVerified={Boolean(profile.identity_verified)}
        backgroundChecked={Boolean(profile.background_checked)}
        planLabel={planLabel(userTier)}
      />

      {!failed.proof && (
        <ProfileProof
          gigsCompleted={gigsCompleted}
          averageRating={userRating?.average_rating}
          totalRatings={userRating?.total_ratings}
          createdAt={profile.created_at as string | null}
        />
      )}

      <ProfileBio bio={profile.bio as string | null} />

      <ProfileSkills skills={skills.map(toProfileSkill)} />

      <div>
        <div className="flex gap-2">
          {isSelf ? (
            <ButtonLink href="/settings" className="flex-[2]">Edit profile</ButtonLink>
          ) : (
            <ButtonLink href={`/messages?to=${id}`} className="flex-[2]">
              <MessageSquare aria-hidden="true" className="h-4 w-4" /> Message
            </ButtonLink>
          )}
          <ShareProfileButton userId={id} name={name} className="flex-1" onStart={() => setUnsharedUrl(null)} onFailed={setUnsharedUrl} />
        </div>
        {showTalentPoolBtn && (
          <Button
            variant="outline"
            aria-pressed={isInPool}
            onClick={handleTalentPoolToggle}
            loading={poolLoading}
            className="mt-2 w-full"
          >
            {!poolLoading && <Bookmark aria-hidden="true" className={cn("h-4 w-4", isInPool && "fill-current")} />}
            {isInPool ? "In talent pool" : "Save to talent pool"}
          </Button>
        )}
        {viewerId && viewerId !== id && (
          <SafetyActions target={{ type: "member", id }} member={{ id, name }} className="mt-2" />
        )}
        <div aria-live="polite">
          {poolFailed && (
            <Notice tone="danger" className="mt-3">We couldn&apos;t update your talent pool. Try again.</Notice>
          )}
          {unsharedUrl && (
            <Notice tone="warning" className="mt-3">We couldn&apos;t share the link. This profile is at {unsharedUrl}</Notice>
          )}
        </div>
      </div>

      <ProfileTabs idPrefix={TAB_IDS} active={activeTab} onSelect={setActiveTab} />

      {activeTab === "work" && (
        <section {...profileTabPanel(TAB_IDS, "work")}>
          {failed.work ? (
            <Notice tone="warning">{COULD_NOT_LOAD}</Notice>
          ) : work.length > 0 ? (
            <WorkGrid items={work} />
          ) : (
            <EmptyState
              icon={ImageIcon}
              title="No work to show yet"
              description={`${firstName} hasn't added photos or videos of their work yet.`}
            />
          )}
        </section>
      )}

      {activeTab === "shop" && (
        <section {...profileTabPanel(TAB_IDS, "shop")}>
          {failed.shop ? (
            <Notice tone="warning">{COULD_NOT_LOAD}</Notice>
          ) : shopClosed ? (
            <Notice tone="info">
              <strong>This shop is closed for now.</strong> {firstName} isn&apos;t taking orders at the moment. Check back later.
            </Notice>
          ) : shopItems.length > 0 ? (
            <>
              <ListingGrid className="lg:grid-cols-2 xl:grid-cols-2">
                {shopItems.map((item) => (
                  <ListingCard key={String(item.id)} listing={toListingCard(item)} headingLevel="h2" />
                ))}
              </ListingGrid>
              <ButtonLink href={`/shop/seller/${id}`} variant="outline" size="sm" className="mt-4">
                See the whole shop
              </ButtonLink>
            </>
          ) : (
            <EmptyState
              icon={ShoppingBag}
              title="Nothing for sale right now"
              description={`${firstName} has no active listings at the moment.`}
            />
          )}
        </section>
      )}

      {activeTab === "reviews" && (
        <section {...profileTabPanel(TAB_IDS, "reviews")}>
          {failed.reviews ? (
            <Notice tone="warning">{COULD_NOT_LOAD}</Notice>
          ) : ratings.length > 0 ? (
            <>
              {totalRatings > 0 && Number.isFinite(hireAgain) && hireAgain > 0 && (
                <p className="mb-3 text-sm text-fg-muted">
                  {hireAgain}% of {totalRatings} {totalRatings === 1 ? "reviewer" : "reviewers"} would hire {firstName} again.
                </p>
              )}
              <ReviewList reviews={ratings.map(toProfileReview)} />
            </>
          ) : (
            <EmptyState
              icon={Star}
              title="No reviews yet"
              description="Reviews appear here after a gig is completed."
            />
          )}
        </section>
      )}

      {languages.length > 0 && (
        <p className="border-t border-line pt-5 text-xs text-fg-subtle">Languages: {languages.join(", ")}</p>
      )}
    </PageContainer>
  );
}
