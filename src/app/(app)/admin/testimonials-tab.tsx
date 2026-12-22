"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Stars } from "@/components/ui/stars";
import { getAdminTestimonials, reviewTestimonial } from "@/lib/actions/admin-testimonials";
import { displayName, ROLE_LABELS, type AdminTestimonial, type TestimonialStatus } from "@/lib/testimonials";

const GROUPS: { status: TestimonialStatus; title: string; empty: string }[] = [
  { status: "pending", title: "Waiting for you", empty: "Nothing to read right now." },
  { status: "approved", title: "Approved", empty: "None approved yet, so the section isn't on the site." },
  { status: "declined", title: "Not shown", empty: "None." },
];

const HIDDEN: Record<NonNullable<AdminTestimonial["hidden"]>, string> = {
  account: "Off the site: account suspended or closing",
  work: "Off the site: their gig or order was refunded or disputed",
};

const when = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/**
 * What members say about NexGigs. Nothing is public until it's approved here.
 * The home and Business pages show the three most recently approved.
 */
export function TestimonialsTab() {
  const [testimonials, setTestimonials] = useState<AdminTestimonial[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await getAdminTestimonials();
    if (result.ok) setTestimonials(result.testimonials);
    else setError(result.error);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function decide(t: AdminTestimonial, decision: "approved" | "declined") {
    setBusyId(t.memberId);
    setError(null);
    const result = await reviewTestimonial({ memberId: t.memberId, version: t.version, decision });
    await load();
    if (!result.ok) setError(result.error);
    setBusyId(null);
  }

  if (!testimonials) {
    return error
      ? <Notice tone="danger">{error}</Notice>
      : <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-fg-subtle" aria-label="Loading" /></div>;
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-fg-muted">
        The home and Business pages show the three you approved most recently. Decide on what&apos;s true and fit to print, not on the stars.
      </p>
      {error && <Notice tone="danger">{error}</Notice>}
      {GROUPS.map(({ status, title, empty }) => {
        const rows = testimonials.filter((t) => t.status === status);
        return (
          <section key={status} aria-labelledby={`testimonials-${status}`} className="space-y-3">
            <h3 id={`testimonials-${status}`} className="text-sm font-bold text-foreground">{title} ({rows.length})</h3>
            {rows.length === 0 && <p className="text-sm text-fg-subtle">{empty}</p>}
            <ul className="space-y-3">
              {rows.map((t) => (
                <li key={t.memberId} className="space-y-3 rounded-card border border-line bg-card p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-3">
                    <Avatar src={t.photo} firstName={t.firstName} lastInitial={t.lastInitial ?? undefined} size="sm" />
                    <p className="min-w-0 flex-1 font-medium text-foreground">
                      {displayName(t.firstName, t.lastInitial)} <span className="font-normal text-fg-muted">· {ROLE_LABELS[t.role]} · {when(t.submittedAt)}</span>
                    </p>
                    {t.hidden && <Badge tone="warning">{HIDDEN[t.hidden]}</Badge>}
                    <Stars rating={t.rating} />
                  </div>
                  <p className="break-words leading-6 text-foreground">{t.quote}</p>
                  <div className="flex flex-wrap gap-2">
                    {status !== "approved" && (
                      <Button size="sm" disabled={busyId !== null} loading={busyId === t.memberId} onClick={() => decide(t, "approved")}>Approve</Button>
                    )}
                    {status !== "declined" && (
                      <Button size="sm" variant="outline" disabled={busyId !== null} onClick={() => decide(t, "declined")}>
                        {status === "approved" ? "Take it down" : "Don't show it"}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
