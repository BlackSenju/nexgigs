"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CheckCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { submitReport } from "@/lib/actions/safety";
import { REPORT_DETAILS_MAX, REPORT_REASONS, TARGET_NOUN, type ReportReason, type ReportTarget } from "@/lib/safety";

interface ReportDialogProps {
  open: boolean;
  targetType: ReportTarget;
  targetId: string;
  onClose: () => void;
  /** Shown after the report is sent, e.g. a button to also block the member. */
  afterSent?: React.ReactNode;
}

/**
 * The report form: a reason, optional details, then a thank-you. A native
 * <dialog>, so focus stays inside and Escape closes it.
 */
export function ReportDialog({ open, targetType, targetId, onClose, afterSent }: ReportDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
    if (open) { setReason(null); setDetails(""); setError(null); setSent(false); }
  }, [open]);

  const noun = TARGET_NOUN[targetType];
  const needsDetails = reason === "other" && !details.trim();

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (!reason || busy) return;
    if (needsDetails) { setError("Tell us what happened"); return; }
    setBusy(true);
    setError(null);
    const result = await submitReport({ targetType, targetId, reason, details: details.trim() || undefined });
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    setSent(true);
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      onClick={(event) => { if (event.target === ref.current && !busy) onClose(); }}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-card border border-line bg-surface-raised p-0 text-foreground shadow-pop backdrop:bg-black/70"
    >
      {sent ? (
        <div className="p-6">
          <CheckCircle className="h-8 w-8 text-green-400" aria-hidden="true" />
          <h2 id={titleId} className="mt-3 text-lg font-semibold">Thanks for telling us</h2>
          <p className="mt-2 text-sm leading-6 text-fg-muted">
            NexGigs will review this {noun}. We don&apos;t tell anyone who reported it.
            If someone is in danger right now, call 911.
          </p>
          {afterSent && <div className="mt-4">{afterSent}</div>}
          <div className="mt-6 flex justify-end">
            <Button type="button" variant="outline" onClick={onClose}>Done</Button>
          </div>
        </div>
      ) : (
        <form onSubmit={send} className="p-6">
          <h2 id={titleId} className="text-lg font-semibold">Report this {noun}</h2>
          <p className="mt-1 text-sm text-fg-muted">What&apos;s wrong? Only NexGigs sees your report.</p>

          <fieldset className="mt-4 space-y-2">
            <legend className="sr-only">Reason</legend>
            {REPORT_REASONS.map((r) => (
              <label
                key={r.value}
                className="flex cursor-pointer gap-3 rounded-lg border border-line px-3 py-2 has-[:checked]:border-brand-orange has-[:checked]:bg-brand-orange/10"
              >
                <input
                  type="radio"
                  name="reason"
                  value={r.value}
                  checked={reason === r.value}
                  onChange={() => setReason(r.value)}
                  className="mt-1 accent-brand-orange"
                />
                <span>
                  <span className="block text-sm font-medium">{r.label}</span>
                  <span className="block text-xs text-fg-muted">{r.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>

          <label className="mt-4 block text-sm">
            <span className="font-medium">Details</span>{" "}
            <span className="text-fg-muted">{reason === "other" ? "(needed)" : "(optional)"}</span>
            <textarea
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              maxLength={REPORT_DETAILS_MAX}
              rows={3}
              placeholder="What happened, and when?"
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
            />
          </label>

          {error && <p role="alert" className="mt-2 text-sm text-brand-red">{error}</p>}

          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" variant="danger" aria-disabled={!reason || busy} disabled={!reason}>
              {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
              Send report
            </Button>
          </div>
        </form>
      )}
    </dialog>
  );
}
