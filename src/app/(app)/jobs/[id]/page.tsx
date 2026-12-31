"use client";

import { SafetyActions } from "@/components/safety/safety-actions";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Bookmark, Briefcase, Calendar, Clock, Pencil, Share2, Trash2, Zap } from "lucide-react";
import { gigPayLabel } from "@/components/jobs/gig-card";
import { Avatar } from "@/components/ui/avatar";
import { BackButton } from "@/components/ui/back-button";
import { Badge } from "@/components/ui/badge";
import { BusinessBadge } from "@/components/ui/business-badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DistanceBand } from "@/components/ui/distance-band";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { formatDollars } from "@/components/ui/price";
import { Rating } from "@/components/ui/rating";
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton";
import { StickyActionBar } from "@/components/ui/sticky-action-bar";
import { isJobSaved, toggleSaveJob, trackJobView, trackViewDuration } from "@/lib/actions/analytics";
import { applyToJob, deleteJob } from "@/lib/actions/jobs";
import { canOpenGig } from "@/lib/gig-visibility";
import { DISCLAIMERS } from "@/lib/legal";
import { signInPath } from "@/lib/route-access";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { BidForm } from "./bid-form";
import { GIG_PUBLIC_COLUMNS } from "@/lib/gig-feed";

type Row = Record<string, unknown>;

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

const num = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** "Dec 5, 2026". A date with no time is read as that calendar day, not as UTC midnight. */
function formatDay(value: string): string {
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

// The server actions answer with a short reason. Reasons we know are reworded
// here; anything else (database errors) is logged and shown as a plain sentence.
const APPLY_FALLBACK = "We couldn't send your bid. Try again.";
const APPLY_MESSAGES: Record<string, string> = {
  "You already applied to this job": "You've already applied to this gig.",
  "Not authenticated": "Sign in to place a bid.",
  "This gig is closed": "This gig isn't taking bids anymore.",
};

const DELETE_FALLBACK = "We couldn't delete this gig. Try again.";
const DELETE_MESSAGES: Record<string, string> = {
  "You can't delete a job someone has already been hired for. Use the dispute flow to cancel a hired gig.":
    "You can't delete a gig someone has already been hired for. To cancel a hired gig, open a dispute.",
  "Job is already deleted": "This gig has already been deleted.",
  "You can only delete your own jobs": "You can only delete your own gigs.",
  "Job not found": "This gig is no longer available.",
  "Not authenticated": "Sign in to delete this gig.",
};

const SAVE_FALLBACK = "Couldn't update your saved gigs. Try again.";

function GigSkeleton() {
  return (
    <SkeletonGroup label="Loading gig" className="mx-auto grid max-w-page gap-x-10 gap-y-6 px-4 py-6 sm:px-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="space-y-4">
        <Skeleton className="h-5 w-28 rounded-full" />
        <Skeleton className="h-8 w-4/5" />
        <Skeleton className="h-4 w-2/3" />
      </div>
      <div className="space-y-4 lg:row-span-2">
        <Skeleton className="h-9 w-32" />
        <Skeleton className="h-16 w-full rounded-card" />
        <Skeleton className="h-28 w-full rounded-card" />
      </div>
      <div className="space-y-3">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-3/4" />
      </div>
    </SkeletonGroup>
  );
}

export default function JobDetailPage() {
  const id = String(useParams().id);
  const router = useRouter();
  const [job, setJob] = useState<Row | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showApply, setShowApply] = useState(false);
  const [bidAmount, setBidAmount] = useState("");

  const [applied, setApplied] = useState(false);
  const [appliedBid, setAppliedBid] = useState<number | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [viewStart] = useState(Date.now());

  async function handleDelete() {
    if (!id || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const result = await deleteJob(id as string);
      if (result.error) {
        console.error("[gig] delete failed:", result.error);
        setDeleteError(DELETE_MESSAGES[result.error] ?? DELETE_FALLBACK);
        setDeleting(false);
        setConfirmingDelete(false);
        return;
      }
      router.push("/gigs");
    } catch (error) {
      console.error("[gig] delete failed:", error);
      setDeleteError(DELETE_FALLBACK);
      setDeleting(false);
      setConfirmingDelete(false);
    }
  }

  // Track view on mount
  useEffect(() => {
    if (id) {
      trackJobView(id as string).catch(() => {});
      isJobSaved(id as string).then(setSaved).catch(() => {});
    }
    // Track duration on unmount
    return () => {
      if (id) {
        const seconds = Math.round((Date.now() - viewStart) / 1000);
        if (seconds > 2) {
          trackViewDuration(id as string, seconds).catch(() => {});
        }
      }
    };
  }, [id, viewStart]);

  async function handleToggleSave() {
    if (!id || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await toggleSaveJob(id as string);
      if (!result.error) {
        setSaved(result.saved);
      } else {
        console.error("[gig] save failed:", result.error);
        setSaveError(result.error === "Not authenticated" ? "Sign in to save gigs." : SAVE_FALLBACK);
      }
    } catch (error) {
      console.error("[gig] save failed:", error);
      setSaveError(SAVE_FALLBACK);
    } finally {
      setSaving(false);
    }
  }

  async function handleShare() {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: text(job?.title) ?? undefined, url });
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

  useEffect(() => {
    async function fetchJob() {
      const supabase = createClient();
      // The column list is built at run time, so the row type is stated here.
      const { data: row, error } = await supabase
        .from("nexgigs_jobs")
        .select(`
          ${GIG_PUBLIC_COLUMNS},
          poster:nexgigs_profiles!poster_id(
            id, first_name, last_initial, city, state, neighborhood,
            verification_tier, identity_verified, created_at
          ),
          milestones:nexgigs_milestones(*)
        `)
        .eq("id", id)
        .single();
      const data = row as unknown as (Record<string, unknown> & { poster_id: string }) | null;

      if (data) {
        const { data: rating } = await supabase.from("nexgigs_user_ratings").select("*").eq("user_id", data.poster_id).single();

        // Check if current user already applied or is the poster
        const { data: { user } } = await supabase.auth.getUser();
        const isPoster = user !== null && data.poster_id === user.id;
        let hasApplied = false;
        if (user) {
          setSignedIn(true);
          setIsOwner(isPoster);

          const { data: existing } = await supabase
            .from("nexgigs_applications")
            .select("id, bid_amount")
            .eq("job_id", id)
            .eq("gigger_id", user.id)
            .maybeSingle();
          if (existing) {
            hasApplied = true;
            setApplied(true);
            setAppliedBid(existing.bid_amount);
          }
        }
        const gig = { ...data, status: data.status as string | null, poster_rating: rating };
        if (canOpenGig(gig, { isPoster, applied: hasApplied })) setJob(gig);
      } else if (error && error.code !== "PGRST116") {
        // PGRST116 is "no such row": the gig doesn't exist. Anything else is a failed load.
        console.error("[gig] load failed:", error);
        setLoadFailed(true);
      }
      setLoading(false);
    }
    if (id) fetchJob();
  }, [id]);

  async function handleApply() {
    setSubmitting(true);
    setApplyError(null);
    try {
      const result = await applyToJob(
        id as string,
        bidAmount ? Number(bidAmount) : null,
        ""
      );
      if (result.error) {
        console.error("[gig] apply failed:", result.error);
        setApplyError(APPLY_MESSAGES[result.error] ?? APPLY_FALLBACK);
        setSubmitting(false);
        return;
      }
      setApplied(true);
      setAppliedBid(bidAmount ? Number(bidAmount) : null);
      setShowApply(false);
      setSubmitting(false);
    } catch (error) {
      console.error("[gig] apply failed:", error);
      setApplyError(APPLY_FALLBACK);
      setSubmitting(false);
    }
  }

  if (loading) return <GigSkeleton />;

  if (!job) {
    return loadFailed ? (
      <EmptyState
        title="We couldn't load this gig"
        description="Check your connection and try again."
        action={<Button type="button" onClick={() => window.location.reload()}>Try again</Button>}
        className="py-24"
      />
    ) : (
      <EmptyState
        icon={Briefcase}
        title="This gig isn't available"
        description="The link may be wrong, or the gig may have been taken down."
        action={<ButtonLink href="/jobs">Browse gigs</ButtonLink>}
        className="py-24"
      />
    );
  }

  const poster = job.poster as Row | null;
  const posterRating = job.poster_rating as Row | null;
  const milestones = (job.milestones as Row[] | null) ?? [];

  const pay = gigPayLabel({
    price: num(job.price),
    priceMin: num(job.price_min),
    priceMax: num(job.price_max),
    hourlyRate: num(job.hourly_rate),
  });
  // Public place names only: the gig's neighbourhood, city and state.
  const place = [text(job.neighborhood), text(job.city), text(job.state)].filter(Boolean).join(", ") || null;
  const duration = text(job.duration_type);
  const startDate = text(job.start_date);
  const applicants = num(job.applications_count) ?? 0;
  const views = num(job.views_count) ?? 0;
  const teamSize = num(job.team_size_needed) ?? 1;

  const posterName = poster
    ? [text(poster.first_name), text(poster.last_initial) ? `${text(poster.last_initial)}.` : null].filter(Boolean).join(" ")
    : "";

  const requirements: [string, string][] = [
    ["People needed", String(teamSize)],
    // No row for background checks: members can't get one yet (Settings
    // has no button for it), and posting never sets requires_background_check.
    ["License", job.requires_license ? "Required" : "Not required"],
  ];

  // The bid bar is the one with a pay summary; the owner's bar holds two links.
  const bidBarShown = !isOwner && !applied && !showApply;
  const barShown = isOwner || bidBarShown;

  return (
    // The bottom padding keeps the fixed action bar from covering the page on phones.
    <div className={cn("mx-auto max-w-page px-4 py-4 sm:px-8 sm:py-8", barShown && "pb-28 sm:pb-8")}>
      <div className="mb-2 flex items-start justify-between gap-3">
        <BackButton fallbackHref="/jobs" />
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={handleShare}>
            <Share2 aria-hidden="true" className="h-4 w-4" /> Share
          </Button>
          {signedIn ? (
            <Button type="button" variant="outline" size="sm" aria-pressed={saved} onClick={handleToggleSave} disabled={saving}>
              <Bookmark aria-hidden="true" className={cn("h-4 w-4", saved && "fill-current")} />
              {saved ? "Saved" : "Save"}
            </Button>
          ) : (
            <ButtonLink href={signInPath(`/jobs/${id}`)} variant="outline" size="sm">
              <Bookmark aria-hidden="true" className="h-4 w-4" /> Sign in to save
            </ButtonLink>
          )}
        </div>
      </div>
      <div aria-live="polite">
        {shareNote && <Notice className="mb-4">{shareNote}</Notice>}
        {saveError && <Notice tone="danger" className="mb-4">{saveError}</Notice>}
      </div>

      <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <header className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {text(job.category) && <Badge>{text(job.category)}</Badge>}
            {Boolean(job.is_urgent) && (
              <Badge tone="accent"><Zap aria-hidden="true" className="h-3 w-3" /> Needed soon</Badge>
            )}
          </div>
          <h1 className="page-title mt-3 leading-tight">{text(job.title)}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-fg-muted">
            <DistanceBand miles={null} place={place} className="text-sm" />
            {duration && (
              <span className="inline-flex items-center gap-1">
                <Clock aria-hidden="true" className="h-4 w-4" /> {duration}
              </span>
            )}
            {startDate && (
              <span className="inline-flex items-center gap-1">
                <Calendar aria-hidden="true" className="h-4 w-4" /> Starts {formatDay(startDate)}
              </span>
            )}
          </div>
        </header>

        {/* Pay and the action: second on phones, pinned alongside on desktop. */}
        <div className="space-y-4 lg:sticky lg:top-24 lg:row-span-2 lg:self-start">
          {/* From tablet up the bid bar below is a card that already shows the pay. */}
          <div className={cn(bidBarShown && "sm:hidden")}>
            <p className="eyebrow">Budget</p>
            <p className="mt-1 text-3xl font-bold tabular-nums tracking-tight text-foreground">{pay}</p>
          </div>

          {isOwner ? (
            <>
              <Notice title="This is your gig" />
              {deleteError && <Notice tone="danger">{deleteError}</Notice>}
              <StickyActionBar>
                <ButtonLink href={`/gigs/applicants?jobId=${id}`} variant="outline">View applicants</ButtonLink>
                <ButtonLink href={`/jobs/${id}/instant-match`}>Find someone now</ButtonLink>
              </StickyActionBar>
              {job.status === "open" && (
                <ButtonLink href={`/jobs/${id}/edit`} variant="outline" className="w-full">
                  <Pencil aria-hidden="true" className="h-4 w-4" /> Edit gig
                </ButtonLink>
              )}
              <Button
                type="button"
                variant="ghost"
                className="w-full text-danger hover:text-danger"
                onClick={() => setConfirmingDelete(true)}
              >
                <Trash2 aria-hidden="true" className="h-4 w-4" /> Delete gig
              </Button>
              <ConfirmDialog
                open={confirmingDelete}
                title="Delete this gig?"
                description="It comes off the gigs board, and any pending applications are rejected."
                confirmLabel="Delete gig"
                confirmVariant="danger"
                busy={deleting}
                onConfirm={handleDelete}
                onCancel={() => setConfirmingDelete(false)}
              />
            </>
          ) : applied ? (
            <Notice tone="success" title="Application sent">
              {appliedBid !== null && appliedBid > 0 && <>Your bid: {formatDollars(appliedBid)}. </>}
              The poster will review your profile and bid.
            </Notice>
          ) : showApply ? (
            <BidForm
              value={bidAmount}
              onChange={setBidAmount}
              placeholder={job.price ? String(job.price) : "0.00"}
              error={applyError}
              submitting={submitting}
              onSubmit={handleApply}
              onCancel={() => setShowApply(false)}
            />
          ) : (
            <StickyActionBar
              summary={(
                <>
                  <p className="text-xs text-fg-muted">Budget</p>
                  <p className="text-xl font-bold tabular-nums tracking-tight text-foreground sm:text-2xl">{pay}</p>
                </>
              )}
            >
              {signedIn ? (
                <Button type="button" size="lg" className="min-w-32" onClick={() => setShowApply(true)}>
                  Bid now
                </Button>
              ) : (
                <ButtonLink href={signInPath(`/jobs/${id}`)} size="lg" className="min-w-32">
                  Sign in to bid
                </ButtonLink>
              )}
            </StickyActionBar>
          )}

          <p className="text-sm text-fg-muted">
            {plural(applicants, "applicant", "applicants")} · {plural(views, "view", "views")}
          </p>

          {poster && (
            <section aria-labelledby="gig-poster" className="rounded-card border border-line bg-card p-4 shadow-card">
              <h2 id="gig-poster" className="eyebrow">Posted by</h2>
              <div className="mt-3 flex items-center gap-3">
                <Avatar
                  firstName={text(poster.first_name) ?? undefined}
                  lastInitial={text(poster.last_initial) ?? undefined}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-foreground">
                    <span>{posterName}</span>
                    <BusinessBadge userId={String(poster.id)} />
                    <Rating average={num(posterRating?.average_rating)} count={num(posterRating?.total_ratings)} />
                  </p>
                </div>
              </div>
              <ButtonLink href={`/profile/${poster.id}`} variant="outline" size="sm" className="mt-4 w-full">
                View profile
              </ButtonLink>
              {signedIn && !isOwner && (
                <SafetyActions
                  target={{ type: "gig", id: String(job.id) }}
                  member={{ id: String(poster.id), name: posterName || "this member" }}
                  className="mt-3 -ml-2"
                />
              )}
            </section>
          )}
        </div>

        <div className="min-w-0 space-y-8">
          <section aria-labelledby="gig-about">
            <h2 id="gig-about" className="section-title">About this gig</h2>
            <p className="mt-3 whitespace-pre-line text-base leading-7 text-fg-muted">{text(job.description)}</p>
          </section>

          <section aria-labelledby="gig-requirements">
            <h2 id="gig-requirements" className="section-title">Requirements</h2>
            <dl className="mt-3 divide-y divide-line rounded-card border border-line bg-card">
              {requirements.map(([label, value]) => (
                <div key={label} className="flex items-baseline justify-between gap-6 px-4 py-3 text-sm">
                  <dt className="text-fg-muted">{label}</dt>
                  <dd className="text-right font-medium text-foreground">{value}</dd>
                </div>
              ))}
            </dl>
          </section>

          {milestones.length > 0 && (
            <section aria-labelledby="gig-milestones">
              <h2 id="gig-milestones" className="section-title">Milestones</h2>
              <ol className="mt-3 divide-y divide-line rounded-card border border-line bg-card">
                {milestones.map((m) => (
                  <li key={m.id as string} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
                    <span className="flex min-w-0 items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-surface-raised text-xs font-semibold text-fg-muted"
                      >
                        {num(m.milestone_number)}
                      </span>
                      <span className="text-foreground">{text(m.title)}</span>
                    </span>
                    {Number(m.amount) > 0 && (
                      <span className="font-semibold tabular-nums text-foreground">{formatDollars(Number(m.amount))}</span>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          )}

          <p className="text-xs leading-5 text-fg-subtle">{DISCLAIMERS.hiringGeneral}</p>
        </div>
      </div>
    </div>
  );
}
