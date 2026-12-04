"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Banknote, Loader2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { listGigProblems, settleGigProblem, type GigProblem } from "@/lib/actions/gig-admin";
import { formatCents, gigStatusLabel } from "@/lib/gig-payments";

const CARD = "rounded-xl border border-line bg-card p-4";
const when = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

type Outcome = "pay_gigger" | "refund_hirer";

/**
 * Gigs that need the owner: a hirer reported a problem or disputed the card
 * payment, or a payout or refund started and didn't finish. Paying the gigger
 * or refunding the hirer moves real money and can't be undone.
 */
export function GigProblemsTab() {
  const [rows, setRows] = useState<GigProblem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ row: GigProblem; outcome: Outcome } | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await listGigProblems();
    if (result.ok) { setRows(result.problems); setError(null); } else { setError(result.error); }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function settle() {
    if (!asking) return;
    setBusy(true);
    setDone(null);
    const result = await settleGigProblem({ hiredJobId: asking.row.id, outcome: asking.outcome });
    setBusy(false);
    setAsking(null);
    if (!result.ok) { setError(result.error); return; }
    setDone(asking.outcome === "pay_gigger" ? "Paid the gigger. Both sides were told." : "Refunded the hirer. Both sides were told.");
    await load();
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-zinc-400">
        Read the note, check the messages between them, then decide. Paying the gigger sends their share; refunding gives
        the hirer everything back, fees included. A gig stuck &quot;Paying out&quot; or &quot;Refunding&quot; can be retried
        5 minutes after it started: an earlier payout or refund in Stripe is found before anything new is made.
      </p>
      {done && <p className="text-sm text-success">{done}</p>}
      {error && <p className="text-sm text-brand-red">{error}</p>}
      {loading && <Loader2 className="mx-auto my-8 h-5 w-5 animate-spin text-zinc-500" aria-label="Loading gig problems" />}
      {!loading && rows.length === 0 && !error && <p className="text-sm text-zinc-500">No gig needs you right now.</p>}

      {!loading && rows.map((row) => {
        const canPay = row.status === "problem" || row.status === "releasing";
        const canRefund = row.status === "problem" || row.status === "cancelling";
        return (
          <article key={row.id} className={CARD}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-bold text-foreground">
                <AlertTriangle className="h-4 w-4 text-accent-ink" aria-hidden="true" />
                {row.jobTitle ?? "Gig"}
              </h3>
              <span className="text-xs text-zinc-400">{gigStatusLabel(row.status)}</span>
            </div>
            <p className="mt-1 text-xs text-zinc-400">
              {row.posterName} hired {row.giggerName}
              {row.hirerTotalCents !== null && ` · hirer paid ${formatCents(row.hirerTotalCents)}`}
              {row.giggerPayoutCents !== null && ` · gigger's share ${formatCents(row.giggerPayoutCents)}`}
            </p>
            {row.problemReportedAt && (
              <p className="mt-1 text-xs text-zinc-500">Reported {when.format(new Date(row.problemReportedAt))}</p>
            )}
            {row.problemNote && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-zinc-200">{row.problemNote}</p>}
            {row.status !== "problem" && (
              <p className="mt-2 text-xs text-accent-ink">
                Started {row.status === "releasing" ? "paying out" : "refunding"} and didn&apos;t finish
                {row.statusBefore ? ` (was ${gigStatusLabel(row.statusBefore)})` : ""}. Retry it below.
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {canPay && (
                <Button size="sm" disabled={busy} onClick={() => setAsking({ row, outcome: "pay_gigger" })}>
                  <Banknote className="h-3.5 w-3.5" aria-hidden="true" /> {row.status === "releasing" ? "Retry payout" : "Pay the gigger"}
                </Button>
              )}
              {canRefund && (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setAsking({ row, outcome: "refund_hirer" })}>
                  <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> {row.status === "cancelling" ? "Retry refund" : "Refund the hirer"}
                </Button>
              )}
            </div>
          </article>
        );
      })}

      <ConfirmDialog
        open={asking !== null}
        title={asking?.outcome === "pay_gigger" ? "Pay the gigger?" : "Refund the hirer?"}
        description={asking && (asking.outcome === "pay_gigger"
          ? `${asking.row.giggerName} gets ${asking.row.giggerPayoutCents !== null ? formatCents(asking.row.giggerPayoutCents) : "their share"}. This can't be undone.`
          : `${asking.row.posterName} gets ${asking.row.hirerTotalCents !== null ? formatCents(asking.row.hirerTotalCents) : "everything"} back and the gig reopens. This can't be undone.`)}
        confirmLabel={asking?.outcome === "pay_gigger" ? "Pay the gigger" : "Refund the hirer"}
        confirmVariant={asking?.outcome === "refund_hirer" ? "danger" : "primary"}
        busy={busy}
        onConfirm={() => void settle()}
        onCancel={() => setAsking(null)}
      />
    </div>
  );
}
