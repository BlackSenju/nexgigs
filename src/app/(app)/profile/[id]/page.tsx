"use client";

import { useParams } from "next/navigation";
import { SafetyActions } from "@/components/safety/safety-actions";
import { useEffect, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { ProfileBanner } from "@/components/profile/profile-banner";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { DistanceBand } from "@/components/ui/distance-band";
import { FounderBadge } from "@/components/ui/founder-badge";
import { Notice } from "@/components/ui/notice";
import { PageContainer, PageHeader } from "@/components/ui/page-header";
import { Rating } from "@/components/ui/rating";
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton";
import { createClient } from "@/lib/supabase/client";
import { tidyPlace } from "@/lib/shop-card";
import { cn } from "@/lib/utils";
import {
  Bookmark,
  CheckCircle,
  Image as ImageIcon,
  MessageSquare,
  ShieldCheck,
  Star,
} from "lucide-react";

// The member's subscription, named as the plan it is. Not a mark of quality.
const PLAN_LABELS: Record<string, string> = {
  pro: "Pro plan",
  elite: "Elite plan",
  business_starter: "Business plan",
  business_growth: "Business plan",
  enterprise: "Business plan",
};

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
      <SkeletonGroup label="Loading profile" className="space-y-6">
        <div className="flex items-center gap-4">
          <Skeleton className="h-20 w-20 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-7 w-48" />
            <Skeleton className="h-4 w-32" />
          </div>
        </div>
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-20 w-full" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-20 rounded-card" />)}
        </div>
      </SkeletonGroup>
    </PageContainer>
  );
}

const PUBLIC_PROFILE_COLUMNS =
  "id, first_name, last_initial, avatar_url, banner_url, bio, city, state, languages, identity_verified, background_checked, is_poster, is_gigger, created_at";

export default function PublicProfilePage() {
  const id = String(useParams().id);
  const [profile, setProfile] = useState<Record<string, unknown> | null>(null);
  const [skills, setSkills] = useState<Array<Record<string, unknown>>>([]);
  const [portfolio, setPortfolio] = useState<Array<Record<string, unknown>>>([]);
  const [ratings, setRatings] = useState<Array<Record<string, unknown>>>([]);
  const [userRating, setUserRating] = useState<Record<string, unknown> | null>(null);
  const [userXp, setUserXp] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [userTier, setUserTier] = useState("free");
  const [viewerTier, setViewerTier] = useState("free");
  const [isInPool, setIsInPool] = useState(false);
  const [poolLoading, setPoolLoading] = useState(false);
  const [poolFailed, setPoolFailed] = useState(false);
  const [viewerId, setViewerId] = useState<string | null>(null);

  useEffect(() => {
    async function fetchProfile() {
      const supabase = createClient();

      const [
        { data: profileData },
        { data: skillsData },
        { data: portfolioData },
        { data: ratingData },
        { data: xpData },
        { data: reviewsData },
        { data: hidden },
      ] = await Promise.all([
        // Named columns, not `*`: a profile row also holds payment and contact fields.
        supabase.from("nexgigs_profiles").select(PUBLIC_PROFILE_COLUMNS).eq("id", id).single(),
        supabase.from("nexgigs_skills").select("*").eq("user_id", id),
        supabase.from("nexgigs_portfolio").select("*").eq("user_id", id).order("created_at", { ascending: false }),
        supabase.from("nexgigs_user_ratings").select("*").eq("user_id", id).single(),
        supabase.from("nexgigs_user_xp").select("*").eq("user_id", id).single(),
        supabase.from("nexgigs_ratings").select(`
          *, rater:nexgigs_profiles!rater_id(first_name, last_initial)
        `).eq("ratee_id", id).order("created_at", { ascending: false }).limit(10),
        // Suspended, or waiting out the 30 days after asking to delete their account.
        supabase.rpc("nexgigs_is_suspended", { p_user_id: id as string }),
      ]);

      // Fail closed: if the check errors or returns nothing, don't show the
      // profile. Signed-out visitors can run this check too.
      if (hidden !== false) {
        setProfile(null);
        setLoading(false);
        return;
      }
      setProfile(profileData);
      setSkills(skillsData ?? []);
      setPortfolio(portfolioData ?? []);
      setUserRating(ratingData);
      setUserXp(xpData);
      setRatings(reviewsData ?? []);

      // Fetch subscription tier
      const { data: sub } = await supabase
        .from("nexgigs_subscriptions")
        .select("tier")
        .eq("user_id", id as string)
        .eq("status", "active")
        .limit(1)
        .single();
      if (sub?.tier) setUserTier(sub.tier);

      // Check viewer's subscription and talent pool status
      const { data: { user: viewer } } = await supabase.auth.getUser();
      if (viewer && viewer.id !== id) {
        setViewerId(viewer.id);
        const { data: viewerSub } = await supabase
          .from("nexgigs_subscriptions")
          .select("tier")
          .eq("user_id", viewer.id)
          .eq("status", "active")
          .limit(1)
          .single();
        const vTier = viewerSub?.tier ?? "free";
        setViewerTier(vTier);

        if (["business_growth", "enterprise"].includes(vTier)) {
          const { data: poolEntry } = await supabase
            .from("nexgigs_talent_pool")
            .select("id")
            .eq("business_user_id", viewer.id)
            .eq("gigger_id", id as string)
            .maybeSingle();
          setIsInPool(!!poolEntry);
        }
      }

      setLoading(false);
    }
    if (id) fetchProfile();
  }, [id]);

  if (loading) return <ProfileSkeleton />;

  if (!profile) {
    return (
      <PageContainer width="narrow">
        <PageHeader
          title="Profile not found"
          description="This profile isn't available. Check the link, or head back to see what's nearby."
        />
        <ButtonLink href="/">Go to home</ButtonLink>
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
        .eq("gigger_id", id as string);
      if (!error) setIsInPool(false);
      else {
        console.error("Talent pool removal failed", error);
        setPoolFailed(true);
      }
    } else {
      const { error } = await supabase
        .from("nexgigs_talent_pool")
        .upsert(
          { business_user_id: viewerId, gigger_id: id as string, tags: [] },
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

  const showTalentPoolBtn = viewerId && ["business_growth", "enterprise"].includes(viewerTier);

  const avgRating = Number(userRating?.average_rating ?? 0);
  const totalRatings = Number(userRating?.total_ratings ?? 0);

  const firstName = String(profile.first_name ?? "");
  const lastInitial = String(profile.last_initial ?? "");
  // The public city and state only; nothing narrower is shown on a profile.
  const place = [
    tidyPlace(profile.city as string | null),
    (profile.state as string | null)?.trim().toUpperCase(),
  ].filter(Boolean).join(", ");
  const planLabel = PLAN_LABELS[userTier];
  const levelTitle = userXp?.level_title ? String(userXp.level_title) : null;
  const languages = (profile.languages as string[] | null) ?? [];

  // Only numbers that come from this member's own records; nothing is shown
  // for a figure that has no reviews or activity behind it.
  const stats = [
    userXp ? { label: "Gigs completed", value: String(Number(userXp.gigs_completed ?? 0)) } : null,
    totalRatings > 0 ? { label: "5-star reviews", value: String(Number(userRating?.five_star_count ?? 0)) } : null,
    totalRatings > 0 && userRating?.would_hire_again_percentage != null
      ? { label: "Would hire again", value: `${Number(userRating.would_hire_again_percentage)}%` }
      : null,
    userXp ? { label: "XP", value: Number(userXp.total_xp ?? 0).toLocaleString("en-US") } : null,
  ].filter((stat): stat is { label: string; value: string } => stat !== null);

  return (
    <PageContainer width="narrow" className="space-y-8">
      <header>
        <ProfileBanner url={profile.banner_url as string | null} className="rounded-card" />
        <div className="-mt-10 ml-4 w-fit rounded-full ring-4 ring-background">
          <Avatar
            src={profile.avatar_url as string | null}
            firstName={firstName}
            lastInitial={lastInitial}
            size="xl"
          />
        </div>
        <div className="mt-3">
          <div className="min-w-0">
            <h1 className="page-title">{firstName} {lastInitial}.</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
              <FounderBadge userId={id} size="md" />
              <DistanceBand miles={null} place={place} className="text-sm" />
              <Rating average={avgRating} count={totalRatings} className="text-sm" />
            </div>
            {userXp && (
              <p className="mt-1 text-xs text-fg-subtle">
                Level {Number(userXp.current_level ?? 1)}{levelTitle && <> &middot; {levelTitle}</>}
              </p>
            )}
          </div>
        </div>

        {(Boolean(profile.identity_verified) || Boolean(profile.background_checked) || planLabel) && (
          <ul className="mt-4 flex flex-wrap gap-2">
            {Boolean(profile.identity_verified) && (
              <li><Badge tone="success"><ShieldCheck aria-hidden="true" className="h-3 w-3" /> ID verified</Badge></li>
            )}
            {Boolean(profile.background_checked) && (
              <li><Badge tone="success"><CheckCircle aria-hidden="true" className="h-3 w-3" /> Background checked</Badge></li>
            )}
            {planLabel && <li><Badge>{planLabel}</Badge></li>}
          </ul>
        )}

        <div className="mt-6 flex flex-wrap gap-2">
          <ButtonLink href={`/messages?to=${id as string}`} className="flex-1">
            <MessageSquare aria-hidden="true" className="h-4 w-4" /> Message
          </ButtonLink>
          {showTalentPoolBtn && (
            <Button
              variant="outline"
              aria-pressed={isInPool}
              onClick={handleTalentPoolToggle}
              loading={poolLoading}
            >
              {!poolLoading && <Bookmark aria-hidden="true" className={cn("h-4 w-4", isInPool && "fill-current")} />}
              {isInPool ? "In talent pool" : "Save to talent pool"}
            </Button>
          )}
        </div>
        {viewerId && viewerId !== id && (
          <SafetyActions
            target={{ type: "member", id }}
            member={{ id, name: `${firstName} ${lastInitial}.` }}
            className="mt-2"
          />
        )}
        <div aria-live="polite">
          {poolFailed && (
            <Notice tone="danger" className="mt-3">We couldn&apos;t update your talent pool. Try again.</Notice>
          )}
        </div>
      </header>

      {Boolean(profile.bio) && (
        <section aria-labelledby="profile-about">
          <h2 id="profile-about" className="section-title">About</h2>
          <p className="mt-3 whitespace-pre-wrap text-base leading-7 text-fg-muted">{profile.bio as string}</p>
        </section>
      )}

      {stats.length > 0 && (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {stats.map((stat) => (
            <div key={stat.label} className="flex flex-col-reverse rounded-card border border-line bg-card p-4 shadow-card">
              <dt className="mt-1 text-xs text-fg-muted">{stat.label}</dt>
              <dd className="text-xl font-bold tabular-nums tracking-tight text-foreground">{stat.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {skills.length > 0 && (
        <section aria-labelledby="profile-skills">
          <h2 id="profile-skills" className="section-title">Skills</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {skills.map((skill) => {
              const years = Number(skill.experience_years);
              return (
                <li
                  key={skill.id as string}
                  className="rounded-full border border-line-strong bg-surface-raised px-3 py-1 text-sm text-foreground"
                >
                  {skill.skill_name as string}
                  {years > 0 && <span className="ml-2 text-xs text-fg-muted">{years} {years === 1 ? "yr" : "yrs"}</span>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {portfolio.length > 0 && (
        <section aria-labelledby="profile-portfolio">
          <h2 id="profile-portfolio" className="section-title">Portfolio</h2>
          <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {portfolio.map((item) => {
              const title = (item.title as string | null) ?? "";
              const mediaUrl = item.media_url as string | null;
              return (
                <li key={item.id as string}>
                  <figure className="overflow-hidden rounded-card border border-line bg-card">
                    <div className="grid aspect-square place-items-center bg-surface-raised">
                      {!mediaUrl ? (
                        <ImageIcon aria-hidden="true" className="h-6 w-6 text-fg-subtle" />
                      ) : (item.media_type as string) === "video" ? (
                        <video src={mediaUrl} controls preload="metadata" aria-label={title || "Portfolio video"} className="h-full w-full object-cover" />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={mediaUrl} alt={title ? "" : "Portfolio item"} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                      )}
                    </div>
                    {title && <figcaption className="truncate px-3 py-2 text-xs text-fg-muted">{title}</figcaption>}
                  </figure>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {ratings.length > 0 && (
        <section aria-labelledby="profile-reviews">
          <h2 id="profile-reviews" className="section-title">
            Reviews <span className="font-normal text-fg-muted">({totalRatings})</span>
          </h2>
          <ul className="mt-3 space-y-3">
            {ratings.map((review) => {
              const rater = review.rater as Record<string, string> | null;
              return (
                <li key={review.id as string} className="rounded-card border border-line bg-card p-4 shadow-card">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-semibold text-foreground">
                      {rater ? `${rater.first_name} ${rater.last_initial}.` : "Anonymous"}
                    </span>
                    <ReviewStars score={Number(review.overall_score ?? 0)} />
                  </div>
                  {Boolean(review.review_text) && (
                    <p className="mt-2 text-sm leading-6 text-fg-muted">{review.review_text as string}</p>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <p className="border-t border-line pt-6 text-xs text-fg-subtle">
        Member since {new Date(profile.created_at as string).toLocaleDateString("en-US", { month: "long", year: "numeric" })}
        {languages.length > 0 && ` · Languages: ${languages.join(", ")}`}
      </p>
    </PageContainer>
  );
}
