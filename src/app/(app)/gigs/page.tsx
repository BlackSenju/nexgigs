"use client";

import { type ReactNode, useEffect, useState } from "react";
import Link from "next/link";
import { Briefcase, CheckCircle2, Clock, Plus } from "lucide-react";
import { gigPayLabel } from "@/components/jobs/gig-card";
import { BackButton } from "@/components/ui/back-button";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { ChipGroup } from "@/components/ui/chip";
import { DistanceBand } from "@/components/ui/distance-band";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { PageContainer, PageHeader } from "@/components/ui/page-header";
import { Price } from "@/components/ui/price";
import { GigListSkeleton } from "@/components/ui/skeleton";
import { createClient } from "@/lib/supabase/client";
import { cn, timeAgo } from "@/lib/utils";
import { GIG_PUBLIC_COLUMNS } from "@/lib/gig-feed";
import { LIVE_HIRE_STATUSES, gigStatusLabel } from "@/lib/gig-payments";

const LIVE_HIRE = [...LIVE_HIRE_STATUSES];
const FINISHED_HIRE = ["completed", "payment_released"];
const HIRE_COLUMNS = `*, job:nexgigs_jobs(${GIG_PUBLIC_COLUMNS}), poster:nexgigs_profiles!poster_id(first_name, last_initial), gigger:nexgigs_profiles!gigger_id(first_name, last_initial)`;

type Row = Record<string, unknown>;
type Tab = "Active" | "Applied" | "Completed" | "Posted";

const TABS: readonly Tab[] = ["Active", "Applied", "Completed", "Posted"];

// How a posted gig's stored status reads on its card.
const POSTED_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  open: { label: "Open", tone: "success" },
  hired: { label: "Hired", tone: "neutral" },
  completed: { label: "Completed", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

/** "in_review" reads as "In review". */
const sentence = (value: string) => {
  const words = value.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

const num = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/** One gig in a list: status on top, title, then where it is and what it pays. */
function GigRow({ status, aside, title, href, meta, amount, children }: {
  status: ReactNode;
  /** Small text opposite the status, e.g. when it was posted. */
  aside?: ReactNode;
  title: string | null;
  /** Makes the whole card a link to the gig. */
  href?: string;
  meta?: ReactNode;
  amount?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li
      className={cn(
        "relative rounded-card border border-line bg-card p-4 shadow-card",
        href && "transition-colors hover:border-line-strong",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        {status}
        {aside && <span className="text-xs text-fg-subtle">{aside}</span>}
      </div>
      <h2 className="mt-2 text-base font-semibold leading-snug text-foreground">
        {href ? (
          <Link
            href={href}
            className="rounded-card after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-card focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-accent-hover"
          >
            {title}
          </Link>
        ) : title}
      </h2>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="min-w-0 text-xs text-fg-muted">{meta}</div>
        {amount}
      </div>
      {children}
    </li>
  );
}

export default function MyGigsPage() {
  const [tab, setTab] = useState<Tab>("Active");
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [data, setData] = useState<{
    active: Row[];
    applied: Row[];
    completed: Row[];
    posted: Row[];
  }>({ active: [], applied: [], completed: [], posted: [] });

  useEffect(() => {
    async function fetchGigs() {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setLoading(false); return; }
      setUserId(user.id);

      const [active, applied, completed, posted] = await Promise.all([
        // Both sides: the gigs you're doing and the ones you hired someone for.
        supabase.from("nexgigs_hired_jobs").select(HIRE_COLUMNS)
          .or(`gigger_id.eq.${user.id},poster_id.eq.${user.id}`).in("status", LIVE_HIRE)
          .order("created_at", { ascending: false }),
        supabase.from("nexgigs_applications").select(`*, job:nexgigs_jobs(${GIG_PUBLIC_COLUMNS})`)
          .eq("gigger_id", user.id).eq("status", "pending"),
        supabase.from("nexgigs_hired_jobs").select(HIRE_COLUMNS)
          .or(`gigger_id.eq.${user.id},poster_id.eq.${user.id}`).in("status", FINISHED_HIRE)
          .order("created_at", { ascending: false }),
        supabase.from("nexgigs_jobs").select(GIG_PUBLIC_COLUMNS)
          .eq("poster_id", user.id).order("created_at", { ascending: false }),
      ]);

      const errors = [active.error, applied.error, completed.error, posted.error].filter(Boolean);
      if (errors.length > 0) {
        console.error("[my gigs] load failed:", errors);
        setLoadFailed(true);
      }

      // The column list is built at run time, so the client can't infer row types.
      const rows = (result: { data: unknown }) => (result.data ?? []) as Row[];
      setData({
        active: rows(active),
        applied: rows(applied),
        completed: rows(completed),
        posted: rows(posted),
      });
      setLoading(false);
    }
    fetchGigs();
  }, []);

  const tabOptions = TABS.map((key) => {
    const count = key === "Applied" ? data.applied.length : key === "Posted" ? data.posted.length : 0;
    return { key, label: count > 0 ? `${key} (${count})` : key };
  });

  const browse = <ButtonLink href="/jobs">Browse gigs</ButtonLink>;

  return (
    <PageContainer width="narrow">
      <BackButton fallbackHref="/dashboard" />
      <PageHeader title="My gigs" />

      <ChipGroup label="Show" options={tabOptions} active={tab} onSelect={setTab} className="mb-6" />

      {loadFailed && (
        <Notice tone="danger" className="mb-4">
          We couldn&apos;t load all of your gigs. Refresh the page to try again.
        </Notice>
      )}

      {loading ? (
        <GigListSkeleton count={3} />
      ) : (
        <>
          {/* Active */}
          {tab === "Active" && (
            data.active.length === 0 ? (
              <EmptyState
                icon={Briefcase}
                title="No active gigs"
                description="Gigs you've been hired for, or hired someone for, show up here while they're in progress."
                action={browse}
              />
            ) : (
              <ul className="space-y-3">
                {data.active.map((gig) => {
                  const job = gig.job as Row | null;
                  const agreed = num(gig.agreed_price);
                  const hiring = gig.poster_id === userId;
                  const other = (hiring ? gig.gigger : gig.poster) as Row | null;
                  const otherName = text(other?.first_name);
                  const status = text(gig.status) ?? "active";
                  return (
                    <GigRow
                      key={gig.id as string}
                      status={<Badge tone={status === "problem" ? "warning" : "success"}>{gigStatusLabel(status)}</Badge>}
                      aside={otherName ? (hiring ? `You hired ${otherName}` : `Hired by ${otherName}`) : undefined}
                      title={text(job?.title)}
                      href={`/gigs/hired/${gig.id as string}`}
                      meta={<DistanceBand miles={null} place={text(job?.city)} />}
                      amount={agreed !== null && <Price amount={agreed} />}
                    />
                  );
                })}
              </ul>
            )
          )}

          {/* Applied */}
          {tab === "Applied" && (
            data.applied.length === 0 ? (
              <EmptyState
                icon={Briefcase}
                title="No pending applications"
                description="Gigs you've applied to show up here until the poster decides."
                action={browse}
              />
            ) : (
              <ul className="space-y-3">
                {data.applied.map((app) => {
                  const job = app.job as Row | null;
                  const bid = num(app.bid_amount);
                  return (
                    <GigRow
                      key={app.id as string}
                      status={<Badge tone="warning"><Clock aria-hidden="true" className="h-3 w-3" /> Pending</Badge>}
                      title={text(job?.title)}
                      href={text(job?.id) ? `/jobs/${text(job?.id)}` : undefined}
                      meta={<DistanceBand miles={null} place={text(job?.city)} />}
                      amount={bid !== null && bid > 0 && (
                        <p className="text-sm text-fg-muted">Your bid: <Price amount={bid} /></p>
                      )}
                    />
                  );
                })}
              </ul>
            )
          )}

          {/* Completed */}
          {tab === "Completed" && (
            data.completed.length === 0 ? (
              <EmptyState
                icon={Briefcase}
                title="No completed gigs yet"
                description="Gigs you've finished show up here."
                action={browse}
              />
            ) : (
              <ul className="space-y-3">
                {data.completed.map((gig) => {
                  const job = gig.job as Row | null;
                  const agreed = num(gig.agreed_price);
                  return (
                    <GigRow
                      key={gig.id as string}
                      status={<Badge tone="success"><CheckCircle2 aria-hidden="true" className="h-3 w-3" /> Completed</Badge>}
                      aside={gig.poster_id === userId ? "You hired" : undefined}
                      href={`/gigs/hired/${gig.id as string}`}
                      title={text(job?.title)}
                      meta={<DistanceBand miles={null} place={text(job?.city)} />}
                      amount={agreed !== null && <Price amount={agreed} />}
                    />
                  );
                })}
              </ul>
            )
          )}

          {/* Posted */}
          {tab === "Posted" && (
            data.posted.length === 0 ? (
              <EmptyState
                icon={Briefcase}
                title="You haven't posted a gig yet"
                description="Gigs you post show up here, along with how many people have applied."
                action={<ButtonLink href="/jobs/post"><Plus aria-hidden="true" className="h-4 w-4" /> Post a gig</ButtonLink>}
              />
            ) : (
              <>
                <ul className="space-y-3">
                  {data.posted.map((job) => {
                    const stored = text(job.status) ?? "";
                    const status = POSTED_STATUS[stored] ?? { label: sentence(stored), tone: "neutral" as const };
                    const applicants = num(job.applications_count) ?? 0;
                    return (
                      <GigRow
                        key={job.id as string}
                        status={status.label ? <Badge tone={status.tone}>{status.label}</Badge> : <span />}
                        aside={`Posted ${timeAgo(job.created_at as string)}`}
                        title={text(job.title)}
                        href={`/jobs/${job.id}`}
                        meta={`${applicants} ${applicants === 1 ? "applicant" : "applicants"}`}
                        amount={(
                          <span className="text-base font-bold tabular-nums tracking-tight text-foreground">
                            {gigPayLabel({
                              price: num(job.price),
                              priceMin: num(job.price_min),
                              priceMax: num(job.price_max),
                              hourlyRate: num(job.hourly_rate),
                            })}
                          </span>
                        )}
                      />
                    );
                  })}
                </ul>
                <ButtonLink href="/jobs/post" variant="outline" className="mt-4 w-full">
                  <Plus aria-hidden="true" className="h-4 w-4" /> Post a gig
                </ButtonLink>
              </>
            )
          )}
        </>
      )}
    </PageContainer>
  );
}
