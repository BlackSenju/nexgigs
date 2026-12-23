"use client";

import { ListingCard, ListingGrid, type ListingCardData } from "@/components/shop/listing-card";
import { Avatar } from "@/components/ui/avatar";
import { ProfileBanner } from "@/components/profile/profile-banner";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChipGroup } from "@/components/ui/chip";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DistanceBand } from "@/components/ui/distance-band";
import { FounderBadge } from "@/components/ui/founder-badge";
import { LevelBadge } from "@/components/ui/level-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice, type NoticeTone } from "@/components/ui/notice";
import { PageContainer, PageHeader } from "@/components/ui/page-header";
import { formatDollars } from "@/components/ui/price";
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton";
import { levelLabel, showsLevelBadge } from "@/lib/levels";
import { createClient } from "@/lib/supabase/client";
import { fetchTotalEarned } from "@/lib/total-earned";
import { uploadPortfolioItem, deletePortfolioItem } from "@/lib/actions/uploads";
import { deleteShopListing } from "@/lib/actions/shop";
import { LISTING_TYPE_LABELS, catalogPriceSuffix, tidyPlace } from "@/lib/shop-card";
import {
  CheckCircle, ExternalLink, Image as ImageIcon, Plus, Settings, Share2,
  ShieldCheck, ShoppingBag, Star, Trash2, Upload,
} from "lucide-react";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";

const TABS = ["Portfolio", "Gigs", "Shop", "Reviews"] as const;
type Tab = (typeof TABS)[number];

// The member's subscription, named as the plan it is. Not a mark of quality.
const PLAN_LABELS: Record<string, string> = {
  pro: "Pro plan",
  elite: "Elite plan",
  business_starter: "Business plan",
  business_growth: "Business plan",
  enterprise: "Business plan",
};

type PendingDelete = { kind: "portfolio" | "listing"; id: string };

/** One of my own listings as the shared listing card shows it. */
function toOwnCard(item: Record<string, unknown>): ListingCardData {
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

/** The stars one reviewer gave, with the score in words for screen readers. */
function ReviewStars({ score }: { score: number }) {
  const stars = Math.max(0, Math.min(5, Math.round(score)));
  if (stars === 0) return null;
  return (
    <span role="img" aria-label={`${stars} out of 5`} className="inline-flex items-center gap-0.5 text-foreground">
      {Array.from({ length: stars }, (_, i) => (
        <Star key={i} aria-hidden="true" className="h-3.5 w-3.5 fill-current" />
      ))}
    </span>
  );
}

function ProfileSkeleton() {
  return (
    <PageContainer width="narrow">
      <SkeletonGroup label="Loading your profile" className="space-y-6">
        <div className="flex items-center gap-4">
          <Skeleton className="h-20 w-20 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-7 w-48" />
            <Skeleton className="h-4 w-32" />
          </div>
        </div>
        <Skeleton className="h-20 w-full rounded-card" />
        <Skeleton className="h-10 w-full rounded-full" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="aspect-square rounded-card" />)}
        </div>
      </SkeletonGroup>
    </PageContainer>
  );
}

export default function MyProfilePage() {
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<Tab>("Portfolio");
  const [uploadingPortfolio, setUploadingPortfolio] = useState(false);
  const [showUpload, setShowUpload] = useState(false);
  const [profile, setProfile] = useState<Record<string, unknown> | null>(null);
  const [skills, setSkills] = useState<Array<Record<string, unknown>>>([]);
  const [portfolio, setPortfolio] = useState<Array<Record<string, unknown>>>([]);
  const [shopItems, setShopItems] = useState<Array<Record<string, unknown>>>([]);
  const [reviews, setReviews] = useState<Array<Record<string, unknown>>>([]);
  const [gigCounts, setGigCounts] = useState({ completed: 0, active: 0, posted: 0 });
  const [xp, setXp] = useState<Record<string, unknown> | null>(null);
  const [earned, setEarned] = useState<number | null>(null);
  const [rating, setRating] = useState<Record<string, unknown> | null>(null);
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
        if (!user) {
          setLoading(false);
          return;
        }
        setUserId(user.id);

        // Use maybeSingle() so missing rows return null instead of erroring
        const [profileRes, skillsRes, portfolioRes, xpRes, ratingRes, reviewsRes, shopRes, activeRes, completedRes, postedRes, earnedTotal] = await Promise.all([
          supabase.from("nexgigs_profiles").select("id, first_name, last_initial, avatar_url, banner_url, bio, city, state, identity_verified, background_checked").eq("id", user.id).maybeSingle(),
          supabase.from("nexgigs_skills").select("*").eq("user_id", user.id),
          supabase.from("nexgigs_portfolio").select("*").eq("user_id", user.id).order("created_at", { ascending: false }),
          supabase.from("nexgigs_user_xp").select("*").eq("user_id", user.id).maybeSingle(),
          supabase.from("nexgigs_user_ratings").select("*").eq("user_id", user.id).maybeSingle(),
          supabase.from("nexgigs_ratings").select("*, rater:nexgigs_profiles!rater_id(first_name, last_initial)").eq("ratee_id", user.id).order("created_at", { ascending: false }).limit(20),
          supabase.from("nexgigs_shop_items").select("*").eq("seller_id", user.id).eq("is_active", true),
          supabase.from("nexgigs_hired_jobs").select("id", { count: "exact", head: true }).eq("gigger_id", user.id).eq("status", "active"),
          supabase.from("nexgigs_hired_jobs").select("id", { count: "exact", head: true }).eq("gigger_id", user.id).eq("status", "completed"),
          supabase.from("nexgigs_jobs").select("id", { count: "exact", head: true }).eq("poster_id", user.id),
          fetchTotalEarned(supabase, user.id),
        ]);

        setProfile(profileRes.data);
        setSkills(skillsRes.data ?? []);
        setPortfolio(portfolioRes.data ?? []);
        setXp(xpRes.data);
        setEarned(earnedTotal);
        setRating(ratingRes.data);
        setReviews(reviewsRes.data ?? []);
        setShopItems(shopRes.data ?? []);
        setGigCounts({ active: activeRes.count ?? 0, completed: completedRes.count ?? 0, posted: postedRes.count ?? 0 });

        // Fetch subscription tier (maybeSingle so missing row is OK)
        const { data: sub } = await supabase
          .from("nexgigs_subscriptions")
          .select("tier")
          .eq("user_id", user.id)
          .eq("status", "active")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (sub?.tier) setUserTier(sub.tier);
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
      setNotice({ tone: "warning", text: "We couldn't copy the link. Open your public shop and copy it from the address bar." });
    }
  }

  if (loading) return <ProfileSkeleton />;
  if (!profile) return (
    <PageContainer width="narrow">
      <PageHeader
        title="Finish setting up your profile"
        description="We don't have your profile details yet. Add them in settings and they'll show up here."
      />
      <ButtonLink href="/settings">Go to settings</ButtonLink>
    </PageContainer>
  );

  const avgRating = Number(rating?.average_rating ?? 0);
  const totalRatings = Number(rating?.total_ratings ?? 0);

  const firstName = String(profile.first_name ?? "");
  const lastInitial = String(profile.last_initial ?? "");
  // The same city and state the public profile shows.
  const place = [
    tidyPlace(profile.city as string | null),
    (profile.state as string | null)?.trim().toUpperCase(),
  ].filter(Boolean).join(", ");
  const planLabel = PLAN_LABELS[userTier];
  const level = xp ? levelLabel(Number(xp.current_level ?? 1), String(xp.level_title ?? "Task Starter")) : "XP and levels";

  return (
    <PageContainer width="narrow" className="space-y-6">
      <ProfileBanner url={profile.banner_url as string | null} className="rounded-card" />
      <header className="!mt-0 flex items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="-mt-10 ml-4 w-fit rounded-full ring-4 ring-background">
            <Avatar src={profile.avatar_url as string} firstName={firstName} lastInitial={lastInitial} size="xl" />
          </div>
          <div className="mt-3 min-w-0">
            <h1 className="page-title">{firstName} {lastInitial}.</h1>
            <FounderBadge userId={userId} size="md" className="mt-2" />
            <DistanceBand miles={null} place={place} className="mt-2 text-sm" />
            <Link href="/rewards" className="mt-1 block w-fit rounded text-xs text-fg-subtle underline-offset-2 hover:text-foreground hover:underline">
              {showsLevelBadge(Number(xp?.current_level)) ? <LevelBadge userId={userId} size="md" label={level} /> : level}
            </Link>
          </div>
        </div>
        <ButtonLink href="/settings" variant="ghost" size="sm" aria-label="Settings">
          <Settings aria-hidden="true" className="h-4 w-4" />
        </ButtonLink>
      </header>

      {(Boolean(profile.identity_verified) || Boolean(profile.background_checked) || planLabel) && (
        <ul className="flex flex-wrap gap-2">
          {Boolean(profile.identity_verified) && (
            <li><Badge tone="success"><ShieldCheck aria-hidden="true" className="h-3 w-3" /> ID verified</Badge></li>
          )}
          {Boolean(profile.background_checked) && (
            <li><Badge tone="success"><CheckCircle aria-hidden="true" className="h-3 w-3" /> Background checked</Badge></li>
          )}
          {planLabel && <li><Badge>{planLabel}</Badge></li>}
        </ul>
      )}

      {Boolean(profile.bio) && (
        <p className="whitespace-pre-wrap text-sm leading-6 text-fg-muted">{profile.bio as string}</p>
      )}

      {skills.length > 0 && (
        <ul aria-label="Skills" className="flex flex-wrap gap-2">
          {skills.map((skill) => (
            <li key={skill.id as string}><Badge>{skill.skill_name as string}</Badge></li>
          ))}
        </ul>
      )}

      <dl className="flex items-stretch justify-around gap-2 rounded-card border border-line bg-card px-2 py-4 text-center shadow-card">
        <div className="flex flex-col-reverse">
          <dt className="text-xs text-fg-muted">Gigs completed</dt>
          <dd className="text-xl font-bold tabular-nums tracking-tight text-foreground">{Number(xp?.gigs_completed ?? 0)}</dd>
        </div>
        {totalRatings > 0 && avgRating > 0 && (
          <div className="flex flex-col-reverse">
            <dt className="text-xs text-fg-muted">{totalRatings} {totalRatings === 1 ? "review" : "reviews"}</dt>
            <dd className="text-xl font-bold tabular-nums tracking-tight text-foreground">{avgRating.toFixed(1)}</dd>
          </div>
        )}
        <div className="flex flex-col-reverse">
          <dt className="text-xs text-fg-muted">
            <Link href="/rewards" className="rounded underline underline-offset-2 hover:text-foreground">XP</Link>
          </dt>
          <dd className="text-xl font-bold tabular-nums tracking-tight text-foreground">{Number(xp?.total_xp ?? 0).toLocaleString("en-US")}</dd>
        </div>
        <div className="flex flex-col-reverse">
          <dt className="text-xs text-fg-muted">Earned</dt>
          <dd className="text-xl font-bold tabular-nums tracking-tight text-foreground">{earned === null ? "—" : formatDollars(Math.round(earned))}</dd>
        </div>
      </dl>

      <div className="flex gap-2">
        <ButtonLink href="/settings" variant="outline" className="flex-1">Edit profile</ButtonLink>
        <ButtonLink href="/earnings" variant="outline" className="flex-1">Earnings</ButtonLink>
      </div>

      <ChipGroup
        label="Profile section"
        options={TABS.map((tab) => ({ key: tab, label: tab }))}
        active={activeTab}
        onSelect={setActiveTab}
      />

      <div aria-live="polite">
        {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      </div>

      {activeTab === "Portfolio" && (
        <section aria-labelledby="me-portfolio">
          <div className="mb-4 flex items-center justify-between gap-4">
            <h2 id="me-portfolio" className="section-title">Portfolio</h2>
            <Button variant="outline" size="sm" aria-expanded={showUpload} onClick={() => setShowUpload(!showUpload)}>
              <Plus aria-hidden="true" className="h-4 w-4" /> Add work
            </Button>
          </div>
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
          {portfolio.length > 0 ? (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {portfolio.map((item) => {
                const title = (item.title as string | null) || "Portfolio item";
                return (
                  <li key={item.id as string} className="relative aspect-square overflow-hidden rounded-card border border-line bg-surface-raised">
                    {(item.media_type as string) === "video" ? (
                      <video src={item.media_url as string} controls preload="metadata" aria-label={title} className="h-full w-full object-cover" />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.media_url as string} alt={title} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                    )}
                    <button
                      type="button"
                      onClick={() => setPendingDelete({ kind: "portfolio", id: item.id as string })}
                      aria-label={`Delete ${title}`}
                      className="absolute right-2 top-2 grid h-9 w-9 place-items-center rounded-full bg-background/80 text-fg-muted backdrop-blur transition-colors hover:text-danger"
                    >
                      <Trash2 aria-hidden="true" className="h-4 w-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              icon={ImageIcon}
              headingLevel="h3"
              title="No portfolio items yet"
              description="Add photos or videos of your work so people can see what you do."
            />
          )}
        </section>
      )}

      {activeTab === "Gigs" && (
        <section aria-labelledby="me-gigs">
          <h2 id="me-gigs" className="section-title mb-4">Gigs</h2>
          <ul className="grid grid-cols-3 gap-3">
            {([["Active", gigCounts.active], ["Completed", gigCounts.completed], ["Posted", gigCounts.posted]] as const).map(([label, count]) => (
              <li key={label}>
                <Link href="/gigs" className="block rounded-card border border-line bg-card p-4 text-center shadow-card transition-colors hover:border-line-strong">
                  <span className="block text-xl font-bold tabular-nums tracking-tight text-foreground">{count}</span>
                  <span className="block text-xs text-fg-muted">{label}</span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <ButtonLink href="/gigs" className="flex-1">View all gigs</ButtonLink>
            <ButtonLink href="/jobs/post" variant="outline" className="flex-1">Post a gig</ButtonLink>
          </div>
        </section>
      )}

      {activeTab === "Shop" && (
        <section aria-labelledby="me-shop">
          <h2 id="me-shop" className="section-title mb-4">Shop</h2>
          <div className="mb-4 flex flex-wrap gap-2">
            <ButtonLink href="/shop/sell" className="w-full sm:w-auto">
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
          {shopItems.length > 0 ? (
            <ListingGrid className="lg:grid-cols-2 xl:grid-cols-2">
              {shopItems.map((item) => (
                <div key={item.id as string} className="relative flex">
                  <ListingCard listing={toOwnCard(item)} headingLevel="h3" className="flex-1" />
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
              headingLevel="h3"
              title="Nothing for sale yet"
              description="List a product or a service and it shows up in the shop and on your public shop page."
            />
          )}
        </section>
      )}

      {activeTab === "Reviews" && (
        <section aria-labelledby="me-reviews">
          <h2 id="me-reviews" className="section-title mb-4">Reviews</h2>
          {reviews.length > 0 ? (
            <ul className="space-y-3">
              {reviews.map((review) => {
                const rater = review.rater as Record<string, string> | null;
                return (
                  <li key={review.id as string} className="rounded-card border border-line bg-card p-4 shadow-card">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-semibold text-foreground">{rater ? `${rater.first_name} ${rater.last_initial}.` : "Anonymous"}</span>
                      <ReviewStars score={Number(review.overall_score ?? 0)} />
                    </div>
                    {Boolean(review.review_text) && <p className="mt-2 text-sm leading-6 text-fg-muted">{review.review_text as string}</p>}
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              icon={Star}
              headingLevel="h3"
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
