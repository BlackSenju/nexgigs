"use client";

// The buttons on a hired gig: Mark done (gigger), Confirm and pay or Report a
// problem (hirer), and Cancel for either side before Mark done. Each asks
// first, since each moves money or starts the 3-day clock.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Textarea } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { cancelGig, confirmGigDone, markGigDone, reportGigProblem } from "@/lib/actions/gig-hire";
import type { GigActions as Allowed, GigRole } from "@/lib/gig-payments";

type Step = "done" | "confirm" | "cancel";

interface Props {
  hiredJobId: string;
  role: GigRole;
  otherName: string;
  actions: Allowed;
}

export function GigActions({ hiredJobId, role, otherName, actions }: Props) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [asking, setAsking] = useState<Step | null>(null);
  const [reporting, setReporting] = useState(false);
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  const any = actions.markDone || actions.confirm || actions.reportProblem || actions.cancel;
  if (!any && !feedback) return null;

  function run(work: () => Promise<{ ok: true } | { ok: false; error: string }>, success: string) {
    setFeedback(null);
    startTransition(async () => {
      const result = await work();
      setAsking(null);
      if (result.ok) {
        setReporting(false);
        setFeedback({ tone: "success", text: success });
        router.refresh();
      } else {
        setFeedback({ tone: "danger", text: result.error });
      }
    });
  }

  const dialogs: Record<Step, { title: string; description: string; label: string; go: () => void }> = {
    done: {
      title: "Mark the job done?",
      description: `${otherName} has 3 days to confirm or report a problem. With no answer, it's confirmed and you're paid. After this, the job can't be cancelled.`,
      label: "Mark done",
      go: () => run(() => markGigDone(hiredJobId), "Marked done. We've told the hirer."),
    },
    confirm: {
      title: "Confirm and pay?",
      description: `This pays ${otherName} now, and can't be undone. Only confirm once the job is finished the way you agreed.`,
      label: "Confirm and pay",
      go: () => run(() => confirmGigDone(hiredJobId), `Done. ${otherName} has been paid.`),
    },
    cancel: {
      title: "Cancel this gig?",
      description: role === "hirer"
        ? "You get back everything you paid, fees included. The gig opens again for your other applicants."
        : "The hirer gets a full refund and the gig opens again for other applicants.",
      label: "Cancel gig",
      go: () => run(() => cancelGig(hiredJobId), "Cancelled. The refund is on its way."),
    },
  };
  const dialog = asking ? dialogs[asking] : null;

  return (
    <section aria-label="What to do next" className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {actions.markDone && (
          <Button onClick={() => setAsking("done")} disabled={busy}>
            <CheckCircle2 aria-hidden="true" className="h-4 w-4" /> Mark done
          </Button>
        )}
        {actions.confirm && (
          <Button onClick={() => setAsking("confirm")} disabled={busy}>
            <CheckCircle2 aria-hidden="true" className="h-4 w-4" /> Confirm and pay
          </Button>
        )}
        {actions.reportProblem && !reporting && (
          <Button variant="outline" onClick={() => setReporting(true)} disabled={busy}>
            <AlertTriangle aria-hidden="true" className="h-4 w-4" /> Report a problem
          </Button>
        )}
        {actions.cancel && (
          <Button variant="ghost" onClick={() => setAsking("cancel")} disabled={busy}>
            <XCircle aria-hidden="true" className="h-4 w-4" /> Cancel gig
          </Button>
        )}
      </div>

      {reporting && (
        <form
          className="space-y-3 rounded-card border border-line bg-card p-4 shadow-card"
          onSubmit={(event) => {
            event.preventDefault();
            run(() => reportGigProblem(hiredJobId, note), "Reported. The payout is on hold and NexGigs support will look at it.");
          }}
        >
          <Textarea
            label="What went wrong?"
            rows={4}
            maxLength={1000}
            required
            value={note}
            onChange={(event) => setNote(event.target.value)}
            hint="NexGigs support reads this and decides who gets the money. The gigger is told a problem was reported."
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="danger" loading={busy} disabled={busy || !note.trim()}>Report problem</Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setReporting(false)}>Never mind</Button>
          </div>
        </form>
      )}

      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}

      <ConfirmDialog
        open={dialog !== null}
        title={dialog?.title ?? ""}
        description={dialog?.description}
        confirmLabel={dialog?.label ?? "OK"}
        confirmVariant={asking === "cancel" ? "danger" : "primary"}
        cancelLabel="Not now"
        busy={busy}
        onConfirm={() => dialog?.go()}
        onCancel={() => setAsking(null)}
      />
    </section>
  );
}
