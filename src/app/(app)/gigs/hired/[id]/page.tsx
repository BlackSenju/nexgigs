import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Briefcase, MessageCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { SafetyActions } from "@/components/safety/safety-actions";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { formatCents, formatRate, gigActionsFor, gigStatusCopy, serviceFeeLabel, type GigRole } from "@/lib/gig-payments";
import { StatusRefresh } from "@/app/(app)/orders/[id]/status-refresh";
import { GigActions } from "./gig-actions";
import { GigReviewForm } from "./gig-review-form";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TONES = {
  pending: { box: "border-line-strong bg-surface-raised", badge: "neutral" },
  success: { box: "border-success/30 bg-success/10", badge: "success" },
  neutral: { box: "border-line-strong bg-card", badge: "neutral" },
  warning: { box: "border-warning/30 bg-warning/10", badge: "warning" },
} as const;

interface Person { first_name: string | null; last_initial: string | null }
interface HireRow {
  id: string;
  job_id: string | null;
  poster_id: string | null;
  gigger_id: string | null;
  status: string;
  agreed_price: number;
  hirer_total_cents: number | null;
  gigger_payout_cents: number | null;
  poster_fee_rate: number | null;
  gigger_commission_rate: number | null;
  confirm_by: string | null;
  confirmed_at: string | null;
  completed_at: string | null;
  problem_note: string | null;
  job: { id: string; title: string } | null;
  poster: Person | null;
  gigger: Person | null;
}

function displayName(person: Person | null, fallback: string) {
  if (!person?.first_name) return fallback;
  return person.last_initial ? `${person.first_name} ${person.last_initial}.` : person.first_name;
}

/** The money lines each side sees: the hirer what they paid, the gigger what they get. */
function moneyLines(hire: HireRow, role: GigRole): [string, string][] {
  const priceCents = Math.round(Number(hire.agreed_price) * 100);
  const lines: [string, string][] = [["Gig price", formatCents(priceCents)]];
  if (role === "hirer" && hire.hirer_total_cents !== null) {
    if (hire.poster_fee_rate !== null) {
      const feeCents = hire.hirer_total_cents - priceCents;
      lines.push([serviceFeeLabel(priceCents, Number(hire.poster_fee_rate), feeCents), formatCents(feeCents)]);
    }
    lines.push(["You paid", formatCents(hire.hirer_total_cents)]);
  }
  if (role === "gigger" && hire.gigger_payout_cents !== null) {
    if (hire.gigger_commission_rate !== null && Number(hire.gigger_commission_rate) > 0) {
      lines.push([`NexGigs commission (${formatRate(Number(hire.gigger_commission_rate))})`,
        `-${formatCents(priceCents - hire.gigger_payout_cents)}`]);
    } else {
      lines.push(["NexGigs fee", "None"]);
    }
    lines.push(["You get", formatCents(hire.gigger_payout_cents)]);
  }
  return lines;
}

export default async function HiredGigPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ paid?: string }>;
}) {
  const { id } = await params;
  const { paid } = await searchParams;
  if (!UUID.test(id)) notFound();
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // RLS shows a hire only to its hirer and its gigger.
  const { data, error } = await supabase.from("nexgigs_hired_jobs")
    .select(`id, job_id, poster_id, gigger_id, status, agreed_price, hirer_total_cents, gigger_payout_cents,
      poster_fee_rate, gigger_commission_rate, confirm_by, confirmed_at, completed_at, problem_note,
      job:nexgigs_jobs(id, title),
      poster:nexgigs_profiles!poster_id(first_name, last_initial),
      gigger:nexgigs_profiles!gigger_id(first_name, last_initial)`)
    .eq("id", id).maybeSingle();
  if (error) throw new Error("Could not load this gig");
  if (!data) notFound();

  const hire = data as unknown as HireRow;
  const role: GigRole = hire.poster_id === user.id ? "hirer" : "gigger";
  const otherId = role === "hirer" ? hire.gigger_id : hire.poster_id;
  const otherName = role === "hirer" ? displayName(hire.gigger, "Your gigger") : displayName(hire.poster, "The hirer");
  const status = gigStatusCopy(hire, role, otherName);
  const actions = gigActionsFor(role, hire);
  const returned = paid === "1" && hire.status === "awaiting_payment";

  // Until both reviews are in, RLS shows you only your own.
  const { data: myReview } = await supabase.from("nexgigs_ratings")
    .select("quality_score, punctuality_score, communication_score, would_hire_again, review_text, visible_at")
    .eq("job_id", hire.id).eq("rater_id", user.id).maybeSingle();

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-6 sm:px-8 sm:py-10">
      <header>
        <p className="flex items-center gap-2 text-sm text-fg-muted">
          <Briefcase aria-hidden="true" className="h-4 w-4" />
          {role === "hirer" ? `You hired ${otherName}` : `Hired by ${otherName}`}
        </p>
        <h1 className="page-title mt-1">{hire.job?.title ?? "Gig"}</h1>
        <Link href="/gigs" className="mt-1 inline-block text-sm text-fg-muted underline underline-offset-2 hover:text-foreground">
          All your gigs
        </Link>
      </header>

      <section role="status" aria-live="polite" className={cn("rounded-card border p-4 sm:p-5", TONES[status.tone].box)}>
        <p className="text-base font-semibold text-foreground">
          {returned ? "Thanks. Stripe is confirming your payment" : status.label}
        </p>
        <p className="mt-1.5 text-sm leading-6 text-fg-muted">{status.detail}</p>
        {hire.status === "problem" && hire.problem_note && (
          <p className="mt-2 text-sm leading-6 text-fg-muted">What was reported: {hire.problem_note}</p>
        )}
      </section>
      {status.waiting && <StatusRefresh />}

      <GigActions hiredJobId={hire.id} role={role} otherName={otherName} actions={actions} />

      {otherId && hire.status !== "awaiting_payment" && (
        <div className="flex flex-wrap gap-2">
          <ButtonLink href="/messages" variant="outline">
            <MessageCircle aria-hidden="true" className="h-4 w-4" />
            Message {otherName}
          </ButtonLink>
          {hire.job_id && (
            <SafetyActions target={{ type: "gig", id: hire.job_id }} member={{ id: otherId, name: otherName }} />
          )}
        </div>
      )}

      <section aria-labelledby="gig-money" className="rounded-card border border-line bg-card shadow-card">
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 id="gig-money" className="text-sm font-semibold">Payment</h2>
          <Badge tone={TONES[status.tone].badge}>{status.label}</Badge>
        </div>
        <dl className="divide-y divide-line">
          {moneyLines(hire, role).map(([label, value]) => (
            <div key={label} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
              <dt className="text-fg-muted">{label}</dt>
              <dd className="font-semibold tabular-nums text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="border-t border-line px-4 py-3 text-xs leading-5 text-fg-subtle">
          The hirer pays when hiring. The money is paid out to the gigger when the job is done.
        </p>
      </section>

      {(actions.review || myReview) && (
        <GigReviewForm
          hiredJobId={hire.id}
          otherName={otherName}
          canWrite={actions.review && !myReview}
          existing={myReview ? {
            quality: myReview.quality_score ?? 0,
            punctuality: myReview.punctuality_score ?? 0,
            communication: myReview.communication_score ?? 0,
            wouldHireAgain: myReview.would_hire_again ?? false,
            review: myReview.review_text,
            visible: myReview.visible_at !== null,
          } : null}
        />
      )}
    </div>
  );
}
