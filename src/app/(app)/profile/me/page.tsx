"use client";

import { ListingCard, ListingGrid, type ListingCardData } from "@/components/shop/listing-card";
import { ProfileBio } from "@/components/profile/profile-bio";
import { ProfileBadges, ProfileHeader } from "@/components/profile/profile-header";
import { ProfileProof } from "@/components/profile/profile-proof";
import { ProfileSkills, toProfileSkill } from "@/components/profile/profile-skills";
import { ProfileTabs, profileTabPanel } from "@/components/profile/profile-tabs";
import { ReviewList, toProfileReview } from "@/components/profile/review-list";
import { ShareProfileButton } from "@/components/profile/share-profile-button";
import { WORK_TILE, WorkGrid, toWorkItem } from "@/components/profile/work-grid";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChipLink } from "@/components/ui/chip";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice, type NoticeTone } from "@/components/ui/notice";
import { PageContainer, PageHeader } from "@/components/ui/page-header";
import { formatDollars } from "@/components/ui/price";
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton";
import { createClient } from "@/lib/supabase/client";
import { uploadPortfolioItem, deletePortfolioItem } from "@/lib/actions/uploads";
import { deleteShopListing } from "@/lib/actions/shop";
import { planLabel, type ProfileTab } from "@/lib/profile-view";
import { LISTING_TYPE_LABELS, catalogPriceSuffix, tidyPlace } from "@/lib/shop-card";
import { fetchTotalEarned } from "@/lib/total-earned";
import { cn } from "@/lib/utils";
import { ExternalLink, Plus, Settings, Share2, ShoppingBag, Star, Trash2, Upload } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";

const TAB_IDS = "me";
const SETUP_LINK = "text-sm font-semibold text-accent-ink hover:text-accent-ink-hover";
const COULD_NOT_LOAD = "We couldn't load this. Refresh the page to try again.";
const NOTHING_FAILED = { proof: false, work: false, shop: false, reviews: false };

type PendingDelete = { kind: "portfolio" | "listing"; id: string };
type Row = Record<string, unknown>;

/** One of my own listings as the shared listing card shows it. */
function toOwnCard(item: Row): ListingCardData {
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
      <SkeletonGroup label="Loading your profile" className="space-y-5">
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

export default function MyProfilePage() {
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  // Parts that failed to load say so; they never pass for "nothing here yet".
  const [failed, setFailed] = useState(NOTHING_FAILED);
  const [activeTab, setActiveTab] = useState<ProfileTab>("work");
  const [uploadingPortfolio, setUploadingPortfolio] = useState(false);
  const [showUpload, setShowUpload] = useState(false);
  const [profile, setProfile] = useState<Row | null>(null);
  const [skills, setSkills] = useState<Row[]>([]);
  const [portfolio, setPortfolio] = useState<Row[]>([]);
  const [shopItems, setShopItems] = useState<Row[]>([]);
  const [reviews, setReviews] = useState<Row[]>([]);
  const [gigsCompleted, setGigsCompleted] = useState(0);
  const [earned, setEarned] = useState<number | null>(null);
  const [rating, setRating] = useState<Row | null>(null);
  const portfolioInputRef = useRef<HTMLInputElement>(null);
  const [portfolioTitle, setPortfolioTitle] = useState("");
  const [portfolioCategory, setPortfolioCategory] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [shopCopied, setShopCopied] = useState(false);
  const [userTier, setUserTier] = useState("free");
  const [notice, setNotice] = useState<{ tone: NoticeTone; text: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    async function load() {
      try {
        const supabase = createClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        setUserId(user.id);

        // maybeSingle() so a missing row returns null instead of an error.
        const [profileRes, skillsRes, portfolioRes, activityRes, ratingRes, reviewsRes, shopRes, subRes, earnedTotal] = await Promise.all([
          supabase.from("nexgigs_profiles").select("id, first_name, last_initial, avatar_url, banner_url, bio, city, state, identity_verified, background_checked, created_at").eq("id", user.id).maybeSingle(),
          supabase.from("nexgigs_skills").select("*").eq("user_id", user.id),
          supabase.from("nexgigs_portfolio").select("*").eq("user_id", user.id).order("created_at", { ascending: false }),
          supabase.from("nexgigs_user_xp").select("gigs_completed").eq("user_id", user.id).maybeSingle(),
          supabase.from("nexgigs_user_ratings").select("*").eq("user_id", user.id).maybeSingle(),
          supabase.from("nexgigs_ratings").select("*, rater:nexgigs_profiles!rater_id(first_name, last_initial)").eq("ratee_id", user.id).order("created_at", { ascending: false }).limit(20),
          supabase.from("nexgigs_shop_items").select("*").eq("seller_id", user.id).eq("is_active", true),
          supabase.from("nexgigs_subscriptions").select("tier").eq("user_id", user.id).eq("status", "active").order("created_at", { ascending: false }).limit(1).maybeSingle(),
          fetchTotalEarned(supabase, user.id),
        ]);

        if (profileRes.error) {
          console.error("Own profile failed to load", profileRes.error);
          setLoadFailed(true);
        }
        const parts = { skills: skillsRes, portfolio: portfolioRes, activity: activityRes, rating: ratingRes, reviews: reviewsRes, listings: shopRes };
        for (const [name, result] of Object.entries(parts)) {
          if (result.error) console.error(`Own profile ${name} failed to load`, result.error);
        }
        setFailed({
          proof: Boolean(activityRes.error || ratingRes.error),
          work: Boolean(portfolioRes.error),
          shop: Boolean(shopRes.error),
          reviews: Boolean(reviewsRes.error),
        });

        setProfile(profileRes.data);
        setSkills(skillsRes.data ?? []);
        setPortfolio(portfolioRes.data ?? []);
        setGigsCompleted(activityRes.data?.gigs_completed ?? 0);
        setEarned(earnedTotal);
        setRating(ratingRes.data);
        setReviews(reviewsRes.data ?? []);
        setShopItems(shopRes.data ?? []);
        if (subRes.data?.tier) setUserTier(subRes.data.tier);
      } catch (error) {
        console.error("Own profile failed to load", error);
        setLoadFailed(true);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  async function handlePortfolioUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    setUploadingPortfolio(true);
    setNotice(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("title", portfolioTitle || file.name);
      formData.append("category", portfolioCategory);
      const result = await uploadPortfolioItem(formData);
      if (result.item) {
        setPortfolio([result.item, ...portfolio]);
        setShowUpload(false);
        setPortfolioTitle("");
        setPortfolioCategory("");
      } else {
        console.error("Portfolio upload failed", result.error);
        setNotice({
          tone: "danger",
          text: "We couldn't upload that file. Use a JPEG, PNG, WebP or GIF image, or an MP4 video, under 10 MB.",
        });
      }
    } catch (error) {
      console.error("Portfolio upload failed", error);
      setNotice({ tone: "danger", text: "We couldn't upload that file. Check your connection and try again." });
    } finally {
      // Lets the same file be chosen again after a failed attempt.
      input.value = "";
      setUploadingPortfolio(false);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    const { kind, id } = pendingDelete;
    setDeleting(true);
    setNotice(null);
    try {
      const result = kind === "portfolio" ? await deletePortfolioItem(id) : await deleteShopListing(id);
      if ("error" in result && result.error) {
        console.error(`Deleting ${kind} failed`, result.error);
        setNotice({
          tone: "danger",
          text: kind === "portfolio"
            ? "We couldn't delete that portfolio item. Try again."
            : "We couldn't delete that listing. Try again.",
        });
      } else if (kind === "portfolio") {
        setPortfolio(portfolio.filter((p) => p.id !== id));
      } else {
        setShopItems(shopItems.filter((i) => i.id !== id));
      }
    } catch (error) {
      console.error(`Deleting ${kind} failed`, error);
      setNotice({ tone: "danger", text: "Something went wrong. Check your connection and try again." });
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  }

  async function handleShareShop() {
    try {
      // The link points at whichever site this is: live, preview or local.
      await navigator.clipboard.writeText(`${window.location.origin}/shop/seller/${userId}`);
      setNotice(null);
      setShopCopied(true);
      setTimeout(() => setShopCopied(false), 2000);
    } catch {
      setNotice({ tone: "warning", text: "We couldn't copy the link. Open your public shop and copy its link from the top of your browser." });
    }
  }

  if (loading) return <ProfileSkeleton />;
  if (!profile) return (
    <PageContainer width="narrow">
      {loadFailed ? (
        <Notice tone="danger" title="We couldn't load your profile">
          Check your connection and refresh the page.
        </Notice>
      ) : (
        <>
          <PageHeader
            title="Finish setting up your profile"
            description="We don't have your profile details yet. Add them in settings and they'll show up here."
          />
          <ButtonLink href="/settings">Go to settings</ButtonLink>
        </>
      )}
    </PageContainer>
  );

  const firstName = String(profile.first_name ?? "");
  const lastInitial = String(profile.last_initial ?? "");
  // The same city and state the public profile shows.
  const place = [
    tidyPlace(profile.city as string | null),
    (profile.state as string | null)?.trim().toUpperCase(),
  ].filter(Boolean).join(", ");
  const work = portfolio.map(toWorkItem);
  const hasBio = Boolean((profile.bio as string | null)?.trim());

  return (
    <PageContainer width="narrow" className="space-y-5">
      <ProfileHeader
        userId={userId}
        firstName={firstName}
        lastInitial={lastInitial}
        avatarUrl={(profile.avatar_url as string | null) ?? null}
        bannerUrl={(profile.banner_url as string | null) ?? null}
        place={place}
        action={
          <ButtonLink href="/settings" variant="ghost" size="sm" aria-label="Settings" className="shrink-0">
            <Settings aria-hidden="true" className="h-5 w-5" />
          </ButtonLink>
        }
      />

      <ProfileBadges
        identityVerified={Boolean(profile.identity_verified)}
        backgroundChecked={Boolean(profile.background_checked)}
        planLabel={planLabel(userTier)}
      />

      {!failed.proof && (
        <ProfileProof
          gigsCompleted={gigsCompleted}
          averageRating={rating?.average_rating}
          totalRatings={rating?.total_ratings}
          createdAt={profile.created_at as string | null}
        />
      )}

      {hasBio ? (
        <ProfileBio bio={profile.bio as string} />
      ) : (
        <p><Link href="/settings" className={SETUP_LINK}>Add one line about what you do</Link></p>
      )}

      {skills.length > 0 ? (
        <ProfileSkills skills={skills.map(toProfileSkill)} />
      ) : (
        <p><Link href="/settings" className={SETUP_LINK}>Add a skill</Link></p>
      )}

      <div className="flex gap-2">
        <ButtonLink href="/settings" className="flex-[2]">Edit profile</ButtonLink>
        {userId && (
          <ShareProfileButton
            userId={userId}
            name={`${firstName} ${lastInitial}.`}
            className="flex-1"
            onStart={() => setNotice(null)}
            onFailed={(url) => setNotice({ tone: "warning", text: `We couldn't share the link. Your profile is at ${url}` })}
          />
        )}
      </div>

      <nav aria-label="Your account" className="flex flex-wrap gap-2">
        <ChipLink href="/gigs">My gigs</ChipLink>
        {/* Only the owner sees this page, so the amount is theirs alone. No "$0" for a new member. */}
        <ChipLink href="/earnings">
          Earnings{earned !== null && earned >= 1 ? ` · ${formatDollars(Math.round(earned))}` : ""}
        </ChipLink>
      </nav>

      <ProfileTabs idPrefix={TAB_IDS} active={activeTab} onSelect={setActiveTab} />

      <div aria-live="polite">
        {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      </div>

      {activeTab === "work" && (
        <section {...profileTabPanel(TAB_IDS, "work")}>
          {failed.work && <Notice tone="warning" className="mb-4">{COULD_NOT_LOAD}</Notice>}
          {showUpload && (
            <Card padding="sm" className="mb-4 space-y-4">
              <div>
                <label htmlFor="portfolio-title" className="field-label">Title</label>
                <input id="portfolio-title" type="text" value={portfolioTitle} onChange={(e) => setPortfolioTitle(e.target.value)} className="field mt-2" />
              </div>
              <div>
                <label htmlFor="portfolio-category" className="field-label">Category</label>
                <input id="portfolio-category" type="text" placeholder="e.g. Logo design" value={portfolioCategory} onChange={(e) => setPortfolioCategory(e.target.value)} className="field mt-2" />
              </div>
              <Button className="w-full" loading={uploadingPortfolio} onClick={() => portfolioInputRef.current?.click()}>
                {uploadingPortfolio ? "Uploading" : <><Upload aria-hidden="true" className="h-4 w-4" /> Choose a photo or video</>}
              </Button>
              <p className="text-xs text-fg-subtle">JPEG, PNG, WebP, GIF or MP4, up to 10 MB.</p>
              <input ref={portfolioInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4" className="hidden" onChange={handlePortfolioUpload} />
            </Card>
          )}
          <WorkGrid items={work} onDelete={(item) => setPendingDelete({ kind: "portfolio", id: item.id })}>
            <li className={cn(WORK_TILE, "bg-transparent")}>
              <button
                type="button"
                aria-expanded={showUpload}
                onClick={() => setShowUpload(!showUpload)}
                className="flex h-full w-full flex-col items-center justify-center gap-1 rounded-control border border-dashed border-accent text-xs font-semibold text-foreground transition-colors hover:bg-card focus-visible:outline-offset-[-2px]"
              >
                <Plus aria-hidden="true" className="h-5 w-5 text-accent-ink" />
                Add work
              </button>
            </li>
            {work.length === 0 && !failed.work && [0, 1].map((slot) => (
              <li key={slot} aria-hidden="true" className="aspect-square rounded-control border border-dashed border-line-strong" />
            ))}
          </WorkGrid>
          {work.length === 0 && !failed.work && (
            <p className="mt-3 text-sm leading-6 text-fg-muted">
              Photos and videos of your work show here first, so people can see what you do.
            </p>
          )}
        </section>
      )}

      {activeTab === "shop" && (
        <section {...profileTabPanel(TAB_IDS, "shop")}>
          <div className="mb-4 flex flex-wrap gap-2">
            <ButtonLink href="/shop/sell" variant="outline" className="w-full sm:w-auto">
              <Plus aria-hidden="true" className="h-4 w-4" /> List something for sale
            </ButtonLink>
            {userId && (
              <>
                <ButtonLink href={`/shop/seller/${userId}`} variant="outline" className="flex-1 sm:flex-none">
                  <ExternalLink aria-hidden="true" className="h-4 w-4" /> View my public shop
                </ButtonLink>
                <Button variant="outline" onClick={handleShareShop} className="flex-1 sm:flex-none">
                  <Share2 aria-hidden="true" className="h-4 w-4" /> {shopCopied ? "Link copied" : "Share my shop"}
                </Button>
              </>
            )}
          </div>
          {failed.shop ? (
            <Notice tone="warning">{COULD_NOT_LOAD}</Notice>
          ) : shopItems.length > 0 ? (
            <ListingGrid className="lg:grid-cols-2 xl:grid-cols-2">
              {shopItems.map((item) => (
                <div key={item.id as string} className="relative flex">
                  <ListingCard listing={toOwnCard(item)} headingLevel="h2" className="flex-1" />
                  {/* Sits above the card's stretched link so it can be pressed on its own. */}
                  <button
                    type="button"
                    onClick={() => setPendingDelete({ kind: "listing", id: item.id as string })}
                    aria-label={`Delete ${String(item.title ?? "listing")}`}
                    className="absolute right-2 top-2 z-10 grid h-9 w-9 place-items-center rounded-full bg-background/80 text-fg-muted backdrop-blur transition-colors hover:text-danger"
                  >
                    <Trash2 aria-hidden="true" className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </ListingGrid>
          ) : (
            <EmptyState
              icon={ShoppingBag}
              title="Nothing for sale yet"
              description="List a product or a service and it shows up in the shop and on your public shop page."
            />
          )}
        </section>
      )}

      {activeTab === "reviews" && (
        <section {...profileTabPanel(TAB_IDS, "reviews")}>
          {failed.reviews ? (
            <Notice tone="warning">{COULD_NOT_LOAD}</Notice>
          ) : reviews.length > 0 ? (
            <ReviewList reviews={reviews.map(toProfileReview)} />
          ) : (
            <EmptyState
              icon={Star}
              title="No reviews yet"
              description="Reviews from people you work with appear here after a gig is completed."
            />
          )}
        </section>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title={pendingDelete?.kind === "listing" ? "Delete this listing?" : "Delete this portfolio item?"}
        description={pendingDelete?.kind === "listing"
          ? "It comes out of the shop straight away. Orders already placed are not affected."
          : "It is removed from your profile and can't be restored."}
        confirmLabel={pendingDelete?.kind === "listing" ? "Delete listing" : "Delete item"}
        confirmVariant="danger"
        busy={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </PageContainer>
  );
}
