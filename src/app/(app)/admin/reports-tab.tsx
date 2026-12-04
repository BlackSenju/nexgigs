"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Ban, CheckCircle, ExternalLink, Flag, Loader2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { adminResolveReport, getAdminReports, type AdminReport } from "@/lib/actions/admin-reports";
import { adminSuspendUser } from "@/lib/actions/admin";
import { REPORT_REASONS, TARGET_NOUN, askAbout } from "@/lib/safety";
import { cn } from "@/lib/utils";

const reasonLabel = (value: string) => REPORT_REASONS.find((r) => r.value === value)?.label ?? value;
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * Admin queue: what members reported, and what NexGigs did about it.
 * onMemberSuspended lets the page refresh its Users list, which it loaded
 * before the suspension.
 */
export function ReportsTab({ onMemberSuspended }: { onMemberSuspended?: () => void }) {
  const [view, setView] = useState<"open" | "closed">("open");
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await getAdminReports(view);
    setReports(result.reports);
    setError(result.error ?? null);
    setLoading(false);
  }, [view]);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        {(["open", "closed"] as const).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setView(v)}
            aria-pressed={view === v}
            className={cn(
              "rounded-lg px-3 py-1.5 text-xs font-medium",
              view === v ? "bg-surface-raised text-foreground" : "text-zinc-400 hover:text-foreground",
            )}
          >
            {v === "open" ? "Needs review" : "Closed"}
          </button>
        ))}
      </div>

      {loading && <Loader2 className="mx-auto my-8 h-5 w-5 animate-spin text-zinc-500" aria-label="Loading reports" />}
      {!loading && error && <p className="text-sm text-brand-red">{error}</p>}
      {!loading && !error && reports.length === 0 && (
        <p className="py-8 text-center text-sm text-zinc-500">
          {view === "open" ? "Nothing to review." : "No closed reports yet."}
        </p>
      )}
      {!loading && reports.map((report) => (
        <ReportCard key={report.id} report={report} onChanged={load} onMemberSuspended={onMemberSuspended} />
      ))}
    </div>
  );
}

function ReportCard({ report, onChanged, onMemberSuspended }: {
  report: AdminReport;
  onChanged: () => Promise<void>;
  onMemberSuspended?: () => void;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmSuspend, setConfirmSuspend] = useState(false);
  const message = typeof report.evidence.content === "string" ? report.evidence.content : null;
  const title = typeof report.evidence.title === "string" ? report.evidence.title : null;

  async function resolve(outcome: "actioned" | "dismissed") {
    setBusy(outcome);
    setError(null);
    const result = await adminResolveReport({ reportId: report.id, outcome, note: note || undefined });
    setBusy(null);
    if (!result.ok) { setError(result.error); return; }
    await onChanged();
  }

  async function suspend() {
    if (!report.reported) return;
    setBusy("suspend");
    setError(null);
    const suspended = await adminSuspendUser(report.reported.id, note || `Report: ${reasonLabel(report.reason)}`);
    if ("error" in suspended && suspended.error) {
      setBusy(null);
      setConfirmSuspend(false);
      setError(suspended.error);
      return;
    }
    // Suspended whatever happens to the report below.
    onMemberSuspended?.();
    const result = await adminResolveReport({ reportId: report.id, outcome: "actioned", note: note || "Member suspended" });
    setBusy(null);
    setConfirmSuspend(false);
    if (!result.ok) { setError(result.error); return; }
    await onChanged();
  }

  return (
    <article className="rounded-xl border border-line bg-card p-4">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Flag className="h-3.5 w-3.5 text-accent-ink" aria-hidden="true" />
        <span className="font-semibold text-foreground">{reasonLabel(report.reason)}</span>
        <span className="text-zinc-500">· {TARGET_NOUN[report.targetType]}</span>
        <span className="text-zinc-500">· {when(report.createdAt)}</span>
        {report.status !== "open" && (
          <span className={cn("rounded px-1.5 py-0.5 font-medium",
            report.status === "actioned" ? "bg-green-900/40 text-green-400" : "bg-surface-raised text-zinc-400")}>
            {report.status === "actioned" ? "Acted on" : "Dismissed"}
          </span>
        )}
      </div>

      <dl className="mt-3 grid gap-1 text-sm sm:grid-cols-[8rem_1fr]">
        <dt className="text-zinc-500">Reported</dt>
        <dd className="text-foreground">
          {report.reported ? (
            <>
              <Link href={`/profile/${report.reported.id}`} className="underline-offset-2 hover:underline">{report.reported.name}</Link>
              {report.reported.openReports > 1 && (
                <span className="ml-2 text-xs text-accent-ink">{report.reported.openReports} open reports</span>
              )}
              {report.reported.suspended && <span className="ml-2 text-xs text-brand-red">Suspended</span>}
            </>
          ) : "A former member"}
        </dd>
        <dt className="text-zinc-500">By</dt>
        <dd className="text-zinc-300">{report.reporter?.name ?? "A former member"}</dd>
        {(title || report.targetHref) && (
          <>
            <dt className="text-zinc-500">What</dt>
            <dd className="text-zinc-300">
              {report.targetHref ? (
                <Link href={report.targetHref} target="_blank" className="inline-flex items-center gap-1 underline-offset-2 hover:underline">
                  {title ?? `Open ${TARGET_NOUN[report.targetType]}`} <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </Link>
              ) : title}
            </dd>
          </>
        )}
        {report.details && (
          <>
            <dt className="text-zinc-500">Details</dt>
            <dd className="whitespace-pre-wrap text-zinc-300">{report.details}</dd>
          </>
        )}
      </dl>

      {message && (
        <blockquote className="mt-3 whitespace-pre-wrap rounded-lg border-l-2 border-brand-orange bg-surface-raised px-3 py-2 text-sm text-zinc-200">
          {message}
        </blockquote>
      )}

      {report.status === "open" ? (
        <div className="mt-4 space-y-2">
          <label className="block text-xs text-zinc-500">
            Note (kept with the report, not sent to anyone)
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-foreground"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            {report.reported && !report.reported.suspended && (
              <Button size="sm" variant="danger" onClick={() => setConfirmSuspend(true)} disabled={busy !== null}>
                <Ban className="h-3.5 w-3.5" aria-hidden="true" /> Suspend member
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => resolve("actioned")} disabled={busy !== null}>
              {busy === "actioned" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle className="h-3.5 w-3.5" aria-hidden="true" />}
              Handled
            </Button>
            <Button size="sm" variant="ghost" onClick={() => resolve("dismissed")} disabled={busy !== null}>
              {busy === "dismissed" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" aria-hidden="true" />}
              Dismiss
            </Button>
          </div>
          <p className="text-xs text-zinc-500">Closing this also closes other open reports about the same {TARGET_NOUN[report.targetType]}.</p>
        </div>
      ) : report.resolutionNote && (
        <p className="mt-3 text-xs text-zinc-500">Note: {report.resolutionNote}</p>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-brand-red">{error}</p>}

      <ConfirmDialog
        open={confirmSuspend}
        title={askAbout("Suspend", report.reported?.name ?? "this member")}
        description="They can still sign in and see their orders, but can't message, list, publish, buy, post gigs or apply. Their listings, shop and gigs are hidden. You can restore them from the Users tab."
        confirmLabel="Suspend"
        confirmVariant="danger"
        busy={busy === "suspend"}
        onConfirm={suspend}
        onCancel={() => setConfirmSuspend(false)}
      />
    </article>
  );
}
