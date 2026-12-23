"use client";

import { useEffect, useState, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { rejectApplication } from "@/lib/actions/applications";
import { previewGigHire, startGigHire, type GigHirePreview } from "@/lib/actions/gig-hire";
import { formatCents, serviceFeeLabel } from "@/lib/gig-payments";
import { giggerPlanLabel, giggerPlanPoints, sortApplicants, type ApplicantSort } from "@/lib/applicant-order";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { BackButton } from "@/components/ui/back-button";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { LevelBadge } from "@/components/ui/level-badge";
import { cn } from "@/lib/utils";
import {
  Users,
  Briefcase,
  CheckCircle,
  XCircle,
  Clock,
  MapPin,
  DollarSign,
  Loader2,
  Star,
} from "lucide-react";
import { Notice } from "@/components/ui/notice";

type FilterStatus = "all" | "pending" | "accepted" | "rejected";

interface GiggerProfile {
  id: string;
  first_name: string;
  last_initial: string;
  city: string;
  state: string;
  avatar_url: string | null;
}

interface Application {
  id: string;
  job_id: string;
  gigger_id: string;
  status: string;
  bid_amount: number | null;
  created_at: string;
  gigger: GiggerProfile;
  job_title: string;
  /** The gigger's active plan, for placement and the badge. */
  plan: string | null;
  averageRating: number;
  totalRatings: number;
  createdAt: string;
}

interface JobRow {
  id: string;
  title: string;
}

function relativeTime(dateStr: string): string {
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  const diff = now - then;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    pending: "bg-yellow-500/20 text-yellow-400 border-yellow-500/30",
    accepted: "bg-green-500/20 text-green-400 border-green-500/30",
    rejected: "bg-red-500/20 text-red-400 border-red-500/30",
  };
  return (
    <span
      className={cn(
        "px-2 py-0.5 text-xs font-semibold rounded-full border capitalize",
        styles[status] ?? "bg-zinc-700 text-zinc-400 border-zinc-600"
      )}
    >
      {status}
    </span>
  );
}

function ApplicantManagementPageInner() {
  const searchParams = useSearchParams();
  const jobIdFilter = searchParams.get("jobId");

  const [applications, setApplications] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterStatus>("all");
  const [sort, setSort] = useState<ApplicantSort>("recommended");
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [filteredJobTitle, setFilteredJobTitle] = useState<string | null>(null);
  const [hiring, setHiring] = useState<{ applicationId: string; preview: GigHirePreview } | null>(null);
  const [checkoutBusy, setCheckoutBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    const supabase = createClient();

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setLoading(false);
      return;
    }

    // Get all jobs posted by this user (exclude soft-deleted) — optionally
    // narrow to a single job when ?jobId= query param is present.
    let jobsQuery = supabase
      .from("nexgigs_jobs")
      .select("id, title")
      .eq("poster_id", user.id)
      .neq("status", "cancelled");

    if (jobIdFilter) {
      jobsQuery = jobsQuery.eq("id", jobIdFilter);
    }

    const { data: jobs } = await jobsQuery;

    if (!jobs || jobs.length === 0) {
      setApplications([]);
      setFilteredJobTitle(null);
      setLoading(false);
      return;
    }

    const jobMap = new Map<string, string>(
      (jobs as JobRow[]).map((j) => [j.id, j.title])
    );
    const jobIds = jobs.map((j: JobRow) => j.id);

    setFilteredJobTitle(
      jobIdFilter && jobs.length === 1 ? (jobs[0] as JobRow).title : null
    );

    // Get all applications for those jobs with gigger profile data
    const { data: apps } = await supabase
      .from("nexgigs_applications")
      .select(
        `
        id, job_id, gigger_id, status, bid_amount, created_at,
        gigger:nexgigs_profiles!gigger_id(
          id, first_name, last_initial, city, state, avatar_url
        )
      `
      )
      .in("job_id", jobIds)
      .order("created_at", { ascending: false });

    // Plans and public ratings, for ordering. Active plans are public, and so
    // are rating totals; a failed read only loses the ordering, not the list.
    const giggerIds = Array.from(new Set((apps ?? []).map((app) => app.gigger_id).filter((id): id is string => Boolean(id))));
    const [{ data: plans, error: plansError }, { data: ratings, error: ratingsError }] = giggerIds.length > 0
      ? await Promise.all([
        supabase.from("nexgigs_subscriptions").select("user_id, tier").in("user_id", giggerIds).eq("status", "active"),
        supabase.from("nexgigs_user_ratings").select("user_id, average_rating, total_ratings").in("user_id", giggerIds),
      ])
      : [{ data: [], error: null }, { data: [], error: null }];
    if (plansError) console.error("Applicant plans failed to load", plansError.code);
    if (ratingsError) console.error("Applicant ratings failed to load", ratingsError.code);
    // A member on two plans gets the better placement.
    const planOf = new Map<string, string>();
    for (const row of plans ?? []) {
      const id = String(row.user_id);
      if (giggerPlanPoints(row.tier) > giggerPlanPoints(planOf.get(id))) planOf.set(id, String(row.tier));
    }
    const ratingOf = new Map((ratings ?? []).map((row) => [String(row.user_id), row]));

    const enriched: Application[] = (apps ?? []).map((app: Record<string, unknown>) => ({
      id: app.id as string,
      job_id: app.job_id as string,
      gigger_id: app.gigger_id as string,
      status: app.status as string,
      bid_amount: app.bid_amount as number | null,
      created_at: app.created_at as string,
      gigger: app.gigger as GiggerProfile,
      job_title: jobMap.get(app.job_id as string) ?? "Unknown Job",
      plan: planOf.get(app.gigger_id as string) ?? null,
      averageRating: Number(ratingOf.get(app.gigger_id as string)?.average_rating ?? 0),
      totalRatings: Number(ratingOf.get(app.gigger_id as string)?.total_ratings ?? 0),
      createdAt: app.created_at as string,
    }));

    setApplications(enriched);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData, jobIdFilter]);

  // Hiring is paying: the hirer sees the total, then pays in Stripe Checkout.
  // The application turns "accepted" once the payment goes through.
  async function handleHire(applicationId: string) {
    setActionLoading(applicationId);
    setNotice(null);
    const result = await previewGigHire(applicationId);
    setActionLoading(null);
    if (!result.ok) {
      setNotice(result.error);
      return;
    }
    setHiring({ applicationId, preview: result.preview });
  }

  async function goToCheckout() {
    if (!hiring) return;
    setCheckoutBusy(true);
    const result = await startGigHire(hiring.applicationId);
    if (!result.ok) {
      setCheckoutBusy(false);
      setHiring(null);
      setNotice(result.error);
      return;
    }
    window.location.assign(result.url);
  }

  async function handleReject(applicationId: string) {
    setActionLoading(applicationId);
    setNotice(null);
    const result = await rejectApplication(applicationId);
    if (result.error) {
      setNotice(`This applicant wasn't declined. ${result.error}`);
      setActionLoading(null);
      return;
    }
    // Immutable update
    setApplications((prev) =>
      prev.map((app) =>
        app.id === applicationId ? { ...app, status: "rejected" } : app
      )
    );
    setActionLoading(null);
  }

  const filtered = sortApplicants(
    filter === "all" ? applications : applications.filter((a) => a.status === filter),
    sort,
  );

  const stats = {
    total: applications.length,
    pending: applications.filter((a) => a.status === "pending").length,
    accepted: applications.filter((a) => a.status === "accepted").length,
    rejected: applications.filter((a) => a.status === "rejected").length,
  };

  const TABS: { label: string; value: FilterStatus; count: number }[] = [
    { label: "All", value: "all", count: stats.total },
    { label: "Pending", value: "pending", count: stats.pending },
    { label: "Accepted", value: "accepted", count: stats.accepted },
    { label: "Rejected", value: "rejected", count: stats.rejected },
  ];

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-4">
        <BackButton fallbackHref="/dashboard" />
        <div className="flex items-center justify-center py-20">
          <Loader2 className="w-6 h-6 text-accent-ink animate-spin" />
          <span className="ml-2 text-zinc-400">Loading applicants...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-4">
      <BackButton fallbackHref="/dashboard" />
      {notice && <Notice tone="danger" className="mb-4">{notice}</Notice>}

      {/* Header */}
      <h1 className="text-2xl font-bold text-foreground">
        {filteredJobTitle ? "Applicants" : "Applicant Management"}
      </h1>
      <p className="text-sm text-zinc-400 mt-1">
        {filteredJobTitle
          ? `Applications for "${filteredJobTitle}"`
          : "Review and manage applications across all your posted jobs."}
      </p>

      {/* Stats Row */}
      <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl bg-card border border-line">
          <Users className="w-5 h-5 text-accent-ink" />
          <div className="mt-2 text-2xl font-bold text-foreground">
            {stats.total}
          </div>
          <div className="text-xs text-zinc-400">Total Applications</div>
        </div>
        <div className="p-4 rounded-xl bg-card border border-line">
          <Clock className="w-5 h-5 text-yellow-400" />
          <div className="mt-2 text-2xl font-bold text-foreground">
            {stats.pending}
          </div>
          <div className="text-xs text-zinc-400">Pending</div>
        </div>
        <div className="p-4 rounded-xl bg-card border border-line">
          <CheckCircle className="w-5 h-5 text-green-400" />
          <div className="mt-2 text-2xl font-bold text-foreground">
            {stats.accepted}
          </div>
          <div className="text-xs text-zinc-400">Accepted</div>
        </div>
        <div className="p-4 rounded-xl bg-card border border-line">
          <XCircle className="w-5 h-5 text-red-400" />
          <div className="mt-2 text-2xl font-bold text-foreground">
            {stats.rejected}
          </div>
          <div className="text-xs text-zinc-400">Rejected</div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="mt-6 flex gap-2">
        {TABS.map((tab) => (
          <button
            key={tab.value}
            onClick={() => setFilter(tab.value)}
            className={cn(
              "px-3 py-1.5 text-sm font-semibold rounded-lg transition-colors",
              filter === tab.value
                ? "bg-brand-orange text-accent-fg"
                : "bg-card text-zinc-400 border border-line hover:text-foreground"
            )}
          >
            {tab.label} ({tab.count})
          </button>
        ))}
      </div>

      {/* Order: plans first by default, or by reviews */}
      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-zinc-400">Sort:</span>
        {([["recommended", "Recommended"], ["best_rated", "Best rated"]] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={sort === value}
            onClick={() => setSort(value)}
            className={cn(
              "px-3 py-1 rounded-lg border text-sm font-medium transition-colors",
              sort === value ? "border-foreground text-foreground" : "border-line text-zinc-400 hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-zinc-400">
        {sort === "recommended"
          ? "Pro and Elite giggers are listed first, then the newest. Choose Best rated to sort by reviews."
          : "Highest rated first. Giggers with no reviews yet come last."}
      </p>

      {/* Applications List */}
      <div className="mt-4 space-y-3">
        {filtered.length === 0 && (
          <div className="text-center py-16">
            <Briefcase className="w-10 h-10 text-zinc-600 mx-auto mb-3" />
            <p className="text-zinc-400 text-sm">
              {filter === "all"
                ? "No applications yet. Post a job to start receiving applications!"
                : `No ${filter} applications.`}
            </p>
          </div>
        )}

        {filtered.map((app) => (
          <div
            key={app.id}
            className="p-4 rounded-xl bg-card border border-line"
          >
            <div className="flex items-start gap-3">
              {/* Avatar */}
              <Avatar
                src={app.gigger?.avatar_url}
                firstName={app.gigger?.first_name}
                lastInitial={app.gigger?.last_initial}
                size="lg"
              />

              {/* Info */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-foreground font-bold text-sm">
                    {app.gigger?.first_name} {app.gigger?.last_initial}.
                  </span>
                  {giggerPlanLabel(app.plan) && (
                    <span className="px-2 py-0.5 text-xs font-semibold rounded-full border border-line text-foreground">
                      {giggerPlanLabel(app.plan)}
                    </span>
                  )}
                  <LevelBadge userId={app.gigger_id} />
                  <StatusBadge status={app.status} />
                </div>
                <div className="mt-1 flex items-center gap-1 text-xs text-zinc-400">
                  {app.totalRatings > 0 ? (
                    <>
                      <Star aria-hidden="true" className="w-3 h-3 fill-current" />
                      <span>
                        {app.averageRating.toFixed(1)} ({app.totalRatings} {app.totalRatings === 1 ? "review" : "reviews"})
                      </span>
                    </>
                  ) : (
                    <span>No reviews yet</span>
                  )}
                </div>

                {/* Job they applied to */}
                <div className="flex items-center gap-1 mt-1 text-xs text-zinc-400">
                  <Briefcase className="w-3 h-3" />
                  <span className="truncate">{app.job_title}</span>
                </div>

                {/* Details row */}
                <div className="flex items-center gap-3 mt-1.5 flex-wrap">
                  {app.gigger?.city && (
                    <div className="flex items-center gap-1 text-xs text-zinc-400">
                      <MapPin className="w-3 h-3" />
                      <span>
                        {app.gigger.city}, {app.gigger.state}
                      </span>
                    </div>
                  )}
                  {app.bid_amount != null && (
                    <div className="flex items-center gap-1 text-xs text-zinc-400">
                      <DollarSign className="w-3 h-3" />
                      <span>${Number(app.bid_amount).toFixed(0)}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-1 text-xs text-zinc-400">
                    <Clock className="w-3 h-3" />
                    <span>{relativeTime(app.created_at)}</span>
                  </div>
                </div>
              </div>

              {/* Actions */}
              {app.status === "pending" && (
                <div className="flex gap-2 flex-shrink-0">
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={actionLoading === app.id}
                    onClick={() => handleHire(app.id)}
                  >
                    {actionLoading === app.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        <CheckCircle className="w-4 h-4 mr-1" />
                        Hire
                      </>
                    )}
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={actionLoading === app.id}
                    onClick={() => handleReject(app.id)}
                  >
                    <XCircle className="w-4 h-4 mr-1" />
                    Reject
                  </Button>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      <ConfirmDialog
        open={hiring !== null}
        title="Hire and pay"
        description={hiring && (
          <>
            <span className="block">Gig price: {formatCents(hiring.preview.priceCents)}</span>
            <span className="block">
              {serviceFeeLabel(hiring.preview.priceCents, hiring.preview.posterFeeRate, hiring.preview.posterFeeCents)}:{" "}
              {formatCents(hiring.preview.posterFeeCents)}
            </span>
            <span className="mt-1 block font-semibold text-foreground">
              You pay {formatCents(hiring.preview.hirerTotalCents)} now
            </span>
            <span className="mt-2 block">
              It&apos;s paid out to the gigger when the job is done. If either of you cancels before then, you get it all back.
            </span>
          </>
        )}
        confirmLabel="Continue to payment"
        busy={checkoutBusy}
        onConfirm={goToCheckout}
        onCancel={() => setHiring(null)}
      />
    </div>
  );
}

export default function ApplicantManagementPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-4xl mx-auto px-4 py-4">
          <BackButton fallbackHref="/dashboard" />
          <div className="flex items-center justify-center py-20">
            <Loader2 className="w-6 h-6 text-accent-ink animate-spin" />
            <span className="ml-2 text-zinc-400">Loading applicants...</span>
          </div>
        </div>
      }
    >
      <ApplicantManagementPageInner />
    </Suspense>
  );
}
